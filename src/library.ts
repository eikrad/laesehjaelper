// The library: books and pages kept on this device, and what has not reached device storage yet.
//
// Every write for a book is one transaction that also carries the book's unsaved pages and, if it
// is unsaved, its book record. So a later successful save of a book saves what failed before, and a
// book record is never stored without the pages it lists. Everything for one book, deletions too, runs
// one after another, in the order it was asked for.
//
// A deleted page is first stored with a mark, so that it can be brought back (src/page-undo.ts). When its Undo
// has ended, `purge` removes it, but only with that very mark: brought back in another tab, it stays. If the
// device has refused to mark it, the deletion is still unsaved. It is then stored on its own, without the page's
// pictures: the page and its place in the list go together, provided the device has the page as this tab last knew
// it. If that is refused as well, every later write of the book tries it again first. A page or book counts as
// removed only once the device has answered; from then on it is never written again, not even by a save that was
// already waiting.
//
// Another tab may have the same book open. A page is stored with the revision it was made from, so that
// storage can keep a check that tab has put on the same text (`DB.saveBook`). A page that is to be read
// in another language and every recognition result (`saveResult`) are stored only on that revision: a page
// changed or deleted elsewhere wins. An adult's own change is stored in any case.
//
// Where a book was left and that a page was checked are no content: they are put on the stored records as
// they are now (`keepPlace`), so they never bring back what another tab has changed or deleted since. A place
// can also go with the change that moved it, in the same transaction. One the device refused waits for the next
// write that succeeds, unless that has its own; a book record never says where its book is open.
//
// What was asked for and is not settled yet is outstanding work, held per book until storage has answered:
// it can still be lost with the tab. Leaving and reopening a book meanwhile therefore goes on with it (`held`):
// with the latest book record asked for, because that is what the device will hold in the end, and with the
// same page objects, but only while the device holds nothing newer from another tab. That something is still to
// be done to a page, a check for example, says nothing about whose text is the latest.
//
// A page whose latest write failed is an unsaved page (GLOSSARY.md). It stays in memory for the
// session, attached to its book, until a later write of that book succeeds or it is deleted.

import { type DeletionOutcome, type FinalDeletion, type PageChange, type PageOutcome, type Place, revisionOf } from "./db";
import { type DeletedMark, sameMark } from "./page-undo";

/** "superseded": the page is newer or deleted on the device, so what recognition did to it was not stored. */
export type SaveResult = "saved" | "unsaved" | "skipped" | "superseded";

/** Device storage, as the library uses it. */
export interface LibraryStore<P, B, R> {
  /**
   * Store the page records and, if given, the book record and where it is open, and remove the deleted pages, all
   * in one transaction. Returns what became of each page record.
   */
  write(book: B | null, pages: readonly PageChange<R>[], at?: Place & { bookId: string }, deletions?: readonly FinalDeletion[]): Promise<PageOutcome<R>[]>;
  /**
   * Put the place on the stored book and, if given, the check on a stored page this tab knows the latest
   * version of. Returns the newer record that kept the page from being checked, or null if it was deleted.
   */
  keepPlace(bookId: string, place: Place, checked?: P): Promise<R | null | undefined>;
  /** Remove one deleted page for good, if the device still has it as it was deleted. */
  removePage(deletion: FinalDeletion): Promise<DeletionOutcome>;
  /** Delete a book record and these pages, all in one transaction. */
  removeBook(bookId: string, pageIds: readonly string[]): Promise<void>;
}

export interface LibraryDeps<P, B, R> {
  store: LibraryStore<P, B, R>;
  /**
   * The record to store for a page; null when the page changed meanwhile and a newer save follows. Rejects when
   * it cannot be made whole, a picture for example: nothing of that write is stored then.
   */
  encode(pg: P, bookId: string): Promise<R | null>;
  /** A page's record is stored now, as given: perhaps with a check from another tab. */
  saved(pg: P, rec: R): void;
  /** What recognition did to a page was not stored: here is the newer page, or null if it was deleted. */
  superseded(pg: P, newer: R | null): void;
  /** A write or deletion failed, or a page could not be made ready for it. */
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
  /** Save the book record as it is now, together with the given pages (one just deleted has its mark) and, if the change moved it, where the book is open. */
  saveBook(book: B, pages?: readonly P[], place?: Place): Promise<SaveResult>;
  /**
   * Save where a book was left and, if given, that a page was checked, after everything still unsaved of the
   * book. The page counts as checked once that is stored, and only while `current` says it is what the adult
   * saw. Rejects when nothing could be stored: a later save then stores the place, but never the check.
   */
  keepPlace(bookId: string, place: Place, check?: { pg: P; current(): boolean }): Promise<R | null | undefined>;
  /** Try once more to save a book's unsaved pages and record. */
  retry(bookId: string): Promise<SaveResult>;
  /** Undo of a deleted page has ended: remove the page for good, unless another tab has brought it back or changed it since. */
  purge(pg: DeletedPage): Promise<void>;
  /** Delete a book with these pages and those this tab still has to remove. Returns whether it is deleted; if not, everything stays as it was. */
  removeBook(book: B, pages: readonly P[]): Promise<boolean>;
  /** Whether Undo of this very deletion has ended, although the page may still be on the device. */
  isFinal(pg: DeletedPage): boolean;
  /** Whether the device has no such page any more. */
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

interface DeletedPage { id?: string; bookId?: string | null; deleted?: DeletedMark }
interface PageLike extends DeletedPage {
  checked?: boolean;
  revision?: string;
  /** Whether the page was checked as this tab last knew it to be stored, whatever has happened to it here since. */
  storedCheck?: boolean;
}
interface BookLike { id: string; pageIds: string[] }

export function createLibrary<P extends PageLike, B extends BookLike, R>(deps: LibraryDeps<P, B, R>): Library<P, B, R> {
  /** `deletes`: the book record differs from the one before only by the given pages, which were deleted. */
  interface Work { book?: B; pages: readonly P[]; place?: Place; check?: boolean; deletes?: boolean }
  /** `onlyDeletes`: the unsaved book record has nothing new but that deleted pages are missing. */
  interface Failed extends Unsaved<P, B> { onlyDeletes?: boolean }
  const unsaved = new Map<string, Failed>();
  const removedPages = new Set<string>();
  const removedBooks = new Set<string>();
  /** Deletions whose Undo has ended, by page ID, until the device has answered. */
  const ended = new Map<string, { bookId: string; mark: DeletedMark }>();
  /** Unsaved pages to be removed for good: they are not stored any more. */
  const final = new WeakSet<P>();
  const queues = new Map<string, Promise<unknown>>();
  /** Per book, the work that has not settled yet, in the order it was asked for. */
  const outstanding = new Map<string, Set<Work>>();
  /** Per book, the latest place the device has refused. */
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

  function entry(bookId: string): Failed {
    let e = unsaved.get(bookId);
    if (!e) unsaved.set(bookId, e = { book: null, pages: [] });
    return e;
  }

  /** Forget saved pages and, once a book record is stored, the unsaved older one. */
  function forget(bookId: string, pages: readonly P[], recordSaved: boolean): boolean {
    const e = unsaved.get(bookId);
    if (!e) return false;
    const before = e.pages.length + (e.book ? 1 : 0);
    e.pages = e.pages.filter(p => !pages.includes(p));
    if (recordSaved || (e.onlyDeletes && !e.pages.some(p => p.deleted))) e.book = null;
    if (!e.pages.length && !e.book) unsaved.delete(bookId);
    return before !== e.pages.length + (e.book ? 1 : 0);
  }

  /** This tab's own deletions that are final and still unsaved. */
  const unsavedDeletions = (bookId: string): FinalDeletion[] => (unsaved.get(bookId)?.pages ?? []).filter(pg => final.has(pg))
    .map(pg => ({ id: pg.id!, bookId, mark: pg.deleted!, own: { base: pg.revision, checked: !!pg.storedCheck } }));

  /** Remove a page for good on the device, and forget its deletion here unless it still has to wait for another page. */
  async function removePage(deletion: FinalDeletion) {
    const { id, bookId, mark } = deletion, outcome = await deps.store.removePage(deletion);
    if (outcome === "alone") return;
    if (outcome === "gone") removedPages.add(id);
    if (sameMark(ended.get(id)?.mark, mark)) ended.delete(id);
    const done = unsaved.get(bookId)?.pages.filter(pg => pg.id === id && sameMark(pg.deleted, mark));
    if (done && forget(bookId, done, false)) deps.changed(bookId);
  }
  async function removeUnsaved(bookId: string) { for (const deletion of unsavedDeletions(bookId)) await removePage(deletion); }

  async function write(bookId: string, work: Work): Promise<SaveResult> {
    if (removedBooks.has(bookId)) return "skipped";
    const place = work.place ?? places.get(bookId);
    /** Pages with an adult's change that this write has taken on. */
    const adults: P[] = [];
    const written: { pg: P; change: PageChange<R> }[] = [];
    let record: B | null, outcomes: PageOutcome<R>[];
    try {
      // First and on their own: they are small, and no list without these pages may be stored before them.
      await removeUnsaved(bookId);
      const failed = unsaved.get(bookId);
      // A newer book record replaces an unsaved older one.
      record = work.book ?? failed?.book ?? null;
      const pages = [...new Set([...work.pages, ...(failed?.pages ?? [])])].filter(p => p.id && !isRemoved(p) && !final.has(p));
      for (const pg of pages) {
        // Taken off before the page is read: a change that comes later is marked again, for its own save.
        const base = pg.revision, ifCurrent = !edited.delete(pg);
        if (!ifCurrent) adults.push(pg);
        const page = await deps.encode(pg, bookId);
        if (page !== null) written.push({ pg, change: { page, base, ifCurrent } });
        else if (!ifCurrent) edited.add(pg);
      }
      if (!record && !written.length) return "skipped";
      // A page that was still the only one stored goes together with what is stored now.
      outcomes = await deps.store.write(record, written.map(w => w.change), place && { bookId, ...place }, unsavedDeletions(bookId));
    } catch (err) {
      // All of it stays together, also the pages that were ready or had not had their turn yet.
      const u = entry(bookId);
      for (const pg of adults) edited.add(pg);
      for (const pg of work.pages) if (pg.id && !isRemoved(pg) && !u.pages.includes(pg)) u.pages.push(pg);
      if (work.book) { u.onlyDeletes = work.deletes && (!u.book || u.onlyDeletes); u.book = work.book; }
      if (place) places.set(bookId, place);
      deps.failed(err);
      deps.changed(bookId);
      return "unsaved";
    }
    const superseded = written.filter(({ pg }, i) => !settle(pg, outcomes[i])).map(w => w.pg);
    // Writes for a book run in order, so a stored record is never older than an unsaved one.
    if (forget(bookId, written.map(w => w.pg), !!record)) deps.changed(bookId);
    places.delete(bookId);
    await removeUnsaved(bookId).catch(deps.failed);
    return work.pages.some(pg => superseded.includes(pg)) ? "superseded" : "saved";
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
    const work = { pages: [pg] };
    return tracked(bookId, work, () => write(bookId, work));
  };

  return {
    save: pg => savePage(pg, true),
    saveResult: pg => savePage(pg, false),
    saveBook(book, pages = [], place) {
      if (removedBooks.has(book.id)) return Promise.resolve("skipped");
      const snapshot = { ...book, pageIds: [...book.pageIds] };
      for (const pg of pages) edited.add(pg);
      const work = { book: snapshot, pages: [...pages], place, deletes: pages.length > 0 && pages.every(pg => pg.deleted) };
      return tracked(book.id, work, () => write(book.id, work));
    },
    keepPlace(bookId, place, check) {
      const job = async () => {
        if (removedBooks.has(bookId)) return undefined;
        // What failed before is saved with this place. The place waits until it is stored on its own as well.
        if (unsaved.has(bookId)) await write(bookId, { pages: [], place });
        places.set(bookId, place);
        if (unsaved.has(bookId)) throw new Error("The book has changes that could not be saved");
        const pg = check?.current() ? check.pg : undefined;
        const newer = await deps.store.keepPlace(bookId, place, pg);
        places.delete(bookId);
        if (pg && newer === undefined) { pg.storedCheck = true; if (check?.current()) pg.checked = true; }
        return newer;
      };
      return check && !removedBooks.has(bookId) ? tracked(bookId, { pages: [check.pg], check: true }, job) : queued(bookId, job);
    },
    retry(bookId) {
      return queued(bookId, () => write(bookId, { pages: [] }));
    },
    async purge({ id, bookId, deleted: mark }) {
      if (!id || !bookId || !mark) return;
      ended.set(id, { bookId, mark });
      await queued(bookId, async () => {
        if (removedBooks.has(bookId)) return;
        // Whether the device has the mark is known only now, after the writes asked for before.
        const own = unsaved.get(bookId)?.pages.find(pg => pg.id === id && sameMark(pg.deleted, mark));
        if (own) { final.add(own); await write(bookId, { pages: [] }); } else await removePage({ id, bookId, mark });
      }).catch(deps.failed);
    },
    removeBook(book, pages) {
      const bookId = book.id, known = [...book.pageIds, ...pages.map(pg => pg.id)];
      return queued(bookId, async () => {
        const waiting = [...ended].filter(([, deletion]) => deletion.bookId === bookId).map(([id]) => id);
        const all = [...known, ...(unsaved.get(bookId)?.pages ?? []).map(pg => pg.id), ...waiting];
        const ids = [...new Set(all.filter((id): id is string => !!id))];
        try { await deps.store.removeBook(bookId, ids); } catch (e) { deps.failed(e); return false; }
        removedBooks.add(bookId); outstanding.delete(bookId); places.delete(bookId);
        for (const id of ids) { removedPages.add(id); ended.delete(id); }
        if (unsaved.delete(bookId)) deps.changed(bookId);
        return true;
      });
    },
    isFinal: pg => !!pg.id && sameMark(ended.get(pg.id)?.mark, pg.deleted),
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
