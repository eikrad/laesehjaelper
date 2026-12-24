// Browser storage for books and pages (IndexedDB). Data stays on the device.

import { resumePage } from "./bookshelf";
import { type DeletedMark, sameMark } from "./page-undo";

type StoreName = "books" | "pages";

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open("laesehjaelper", 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore("books", { keyPath: "id" });
        d.createObjectStore("pages", { keyPath: "id" }).createIndex("book", "bookId");
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

async function run<R>(store: StoreName, mode: IDBTransactionMode, fn: (o: IDBObjectStore) => IDBRequest<R>): Promise<R> {
  const d = await open();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => res(req.result);
    tx.onerror = () => rej(tx.error);
  });
}

const answer = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Run `steps` on books and pages in one transaction: everything in it is stored, or nothing. */
async function transact<T>(steps: (books: IDBObjectStore, pages: IDBObjectStore) => Promise<T>): Promise<T> {
  const d = await open();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(["books", "pages"], "readwrite");
    let result: T, failure: unknown;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error);
    steps(tx.objectStore("books"), tx.objectStore("pages")).then(r => { result = r; }, e => {
      failure = e;
      try { tx.abort(); } catch { /* The failed request has already ended it. */ }
    });
  });
}

/** A stored record's revision; "" for one stored before pages had revisions, undefined when nothing is stored. */
export const revisionOf = (stored: { revision?: string } | undefined) => stored && (stored.revision ?? "");

/** What the storage rules look at in a page record. */
export interface StoredPage {
  id?: string;
  revision?: string;
  /** Which recognition the text comes from; missing in older books. Corrections keep it. */
  recognition?: string;
  checked?: boolean;
  deleted?: DeletedMark;
}
/**
 * A page record to store, and the revision this tab made it from (undefined if it knows of none stored).
 * `ifCurrent`: store it only if that is still the stored revision.
 */
export interface PageChange<R> { page: R; base: string | undefined; ifCurrent?: boolean }
/** The page record as it is stored now, or what kept it from being stored: a newer one, or null if the page was deleted. */
export type PageOutcome<R> = { page: R } | { newer: R | null };

/** Where a book was left, and when. The pages shown become its page list only if the book has none (older versions). */
export interface Place { pageId: string; updated: number; pageIds?: string[] }

/** What the storage rules look at in a book record; older versions stored it without a page list. */
export interface StoredBook { id: string; pageIds?: string[]; lastPage?: number; updated?: number; cover?: string | null }

/**
 * A deleted page whose undo time is over, to be removed for good: only with exactly this mark, so that a page
 * brought back in another tab stays. `own` is for a deletion of this tab that the device has refused to mark:
 * the page may then also be removed as this tab last knew it to be stored. A check changes no revision.
 */
export interface FinalDeletion { id: string; bookId: string; mark: DeletedMark; own?: { base: string | undefined; checked: boolean } }
/** "gone": the device has no such page (any more). "kept": it has another version of it. "alone": the book has no other page stored yet. */
export type DeletionOutcome = "gone" | "kept" | "alone";

/** Whether a stored record is a page of this book: not missing, not deleted, not another book's. */
const isPageOf = (bookId: string, page: (StoredPage & { bookId?: string }) | undefined) => page?.bookId === bookId && !page.deleted;

/** The book left at `place`, which must be a page of it. A page the list has lost is one all the same (openBook shows it at the end). */
function leftAt<B extends StoredBook>(book: B, place: Place): B {
  const list = book.pageIds?.length ? book.pageIds : place.pageIds ?? [];
  const pageIds = list.includes(place.pageId) ? list : [...list, place.pageId];
  return { ...book, pageIds, lastPage: pageIds.indexOf(place.pageId), updated: place.updated };
}

/** Where a book stored as `before` is open in a new page order: on the same page, or else at the same number. */
function samePlace(before: StoredBook, pageIds: string[]): number {
  const at = pageIds.indexOf(before.pageIds?.[before.lastPage ?? 0] ?? "");
  return at >= 0 ? at : resumePage(before.lastPage, pageIds.length);
}

/** Remove a page for good, and one the device could not mark from its book's list as well. That book is changed as it is stored now. */
async function remove(books: IDBObjectStore, pages: IDBObjectStore, { id, bookId, mark, own }: FinalDeletion): Promise<DeletionOutcome> {
  const page = await answer<(StoredPage & { bookId?: string }) | undefined>(pages.get(id));
  if (!page) return "gone";
  if (page.bookId === bookId && sameMark(page.deleted, mark)) { pages.delete(id); return "gone"; }
  const book = await answer<StoredBook | undefined>(books.get(bookId));
  if (!own || !book || !isPageOf(bookId, page) || revisionOf(page) !== own.base || !!page.checked !== own.checked) return "kept";
  const all = await answer<StoredPage[]>(pages.index("book").getAll(bookId));
  if (!all.some(other => other.id !== id && isPageOf(bookId, other))) return "alone";
  pages.delete(id);
  const pageIds = (book.pageIds ?? []).filter(other => other !== id);
  books.put({ ...book, pageIds, lastPage: samePlace(book, pageIds), ...(book.pageIds?.[0] === id ? { cover: null } : {}) });
  return "gone";
}

export const DB = {
  /** Compare and replace in one transaction: another tab's edits, checks and deletions always win. */
  replacePage: async <T extends { id: string; revision?: string }>(page: T, expectedRevision: string | undefined, wasChecked = false): Promise<boolean> => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction("pages", "readwrite"), store = tx.objectStore("pages");
      let replaced = false;
      const r = store.get(page.id);
      r.onsuccess = () => {
        if (!r.result || revisionOf(r.result) !== (expectedRevision ?? "") || !!r.result.checked !== wasChecked) return;
        store.put(page); replaced = true;
      };
      tx.oncomplete = () => resolve(replaced);
      tx.onabort = () => reject(tx.error);
    });
  },
  /** Store a new book and its pages in one transaction: all of them or none. */
  putBook: async (book: object | null, pages: readonly object[]): Promise<void> => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(["books", "pages"], "readwrite");
      let failure: unknown;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(failure || tx.error);
      try {
        for (const page of pages) tx.objectStore("pages").put(page);
        if (book) tx.objectStore("books").put(book);
      } catch (e) {
        failure = e; tx.abort();
      }
    });
  },
  /**
   * Store changed pages and, if given, their book record in one transaction: all of them or none. A page
   * keeps the check another tab has put on the very text that was changed: the same stored revision, from the
   * same recognition. Returns for each page what became of it.
   *
   * Where the book is open is no part of the record: a stored book stays on its page, wherever that is in the
   * new order, unless `at` names another page the book has once this is stored. `deletions` are removed with it.
   */
  saveBook: <R extends StoredPage, B extends StoredBook>(book: B | null, changes: readonly PageChange<R>[], at?: Place & { bookId: string }, deletions: readonly FinalDeletion[] = []): Promise<PageOutcome<R>[]> =>
    transact(async (books, pages) => {
      const outcomes: PageOutcome<R>[] = [];
      for (const { page, base, ifCurrent } of changes) {
        const stored = await answer<R | undefined>(pages.get(page.id!)), current = revisionOf(stored) === base;
        if (ifCurrent && !current) { outcomes.push({ newer: stored && !stored.deleted ? stored : null }); continue; }
        const checked = current && stored?.checked && stored.recognition === page.recognition;
        const saved = checked ? { ...page, checked: true } : page;
        pages.put(saved); outcomes.push({ page: saved });
      }
      for (const deletion of deletions) await remove(books, pages, deletion);
      const bookId = book?.id ?? at?.bookId;
      if (!bookId) return outcomes;
      const before = await answer<StoredBook | undefined>(books.get(bookId));
      const moved = at && isPageOf(bookId, await answer(pages.get(at.pageId)));
      if (book) {
        const kept = before ? { ...book, lastPage: samePlace(before, book.pageIds ?? []) } : book;
        books.put(moved ? { ...leftAt(kept, at), updated: book.updated ?? at.updated } : kept);
      } else if (before && moved) books.put(leftAt(before, at));
      return outcomes;
    }),
  /** Remove one deleted page for good, if the device still has it as it was deleted. */
  removePage: (deletion: FinalDeletion): Promise<DeletionOutcome> => transact((books, pages) => remove(books, pages, deletion)),
  /** Delete a book and these pages of it: all of them or none. */
  removeBook: (bookId: string, pageIds: readonly string[]): Promise<void> =>
    transact(async (books, pages) => { for (const id of pageIds) pages.delete(id); books.delete(bookId); }),
  /** One stored page. */
  page: <T>(id: string) => run("pages", "readonly", (o) => o.get(id) as IDBRequest<T | undefined>),
  /**
   * Save where a book was left and, if given, that a page was checked, on the records as they are stored now:
   * nothing else in them changes, and nothing is created. A place that is no page of the book changes nothing.
   * A page counts as checked only if its stored revision is still the given one. Otherwise returns what is
   * stored instead, or null if the page was deleted.
   */
  keepPlace: <T extends StoredPage>(bookId: string, place: Place, check?: { id: string; revision: string | undefined }): Promise<T | null | undefined> =>
    transact(async (books, pages) => {
      const book = await answer<StoredBook | undefined>(books.get(bookId));
      if (book && isPageOf(bookId, await answer(pages.get(place.pageId)))) books.put(leftAt(book, place));
      if (!check) return undefined;
      const page = await answer<T | undefined>(pages.get(check.id));
      if (!book || !page || !isPageOf(bookId, page)) return null;
      if (revisionOf(page) !== check.revision) return page;
      pages.put({ ...page, checked: true });
      return undefined;
    }),
  put: <T>(store: StoreName, value: T) => run(store, "readwrite", (o) => o.put(value)),
  del: (store: StoreName, key: string) => run(store, "readwrite", (o) => o.delete(key)),
  all: <T>(store: StoreName) => run(store, "readonly", (o) => o.getAll() as IDBRequest<T[]>),
  pagesOf: <T>(bookId: string) => run("pages", "readonly", (o) => o.index("book").getAll(bookId) as IDBRequest<T[]>),
};
