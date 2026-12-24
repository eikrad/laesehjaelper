// Browser storage for books and pages (IndexedDB). Data stays on the device.

import { resumePage } from "./bookshelf";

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

/** Change books and pages in one transaction: all of `change` or nothing. */
async function atomic(change: (books: IDBObjectStore, pages: IDBObjectStore) => void): Promise<void> {
  const d = await open();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(["books", "pages"], "readwrite");
    let failure: unknown;
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure || tx.error);
    try { change(tx.objectStore("books"), tx.objectStore("pages")); } catch (e) { failure = e; tx.abort(); }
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
  deleted?: object;
}
/**
 * A page record to store, and the revision this tab made it from (undefined if it knows of none stored).
 * `ifCurrent`: store it only if that is still the stored revision.
 */
export interface PageChange<R> { page: R; base: string | undefined; ifCurrent?: boolean }
/** The page record as it is stored now, or what kept it from being stored: a newer one, or null if the page was deleted. */
export type PageOutcome<R> = { page: R } | { newer: R | null };

/** What the storage rules look at in a book record; older versions stored it without a page list. */
export interface StoredBook { id: string; pageIds?: string[]; lastPage?: number; updated?: number }

/** Where a stored book is open in a new page order: on the same page, or, without it, at the same number. */
function samePlace(stored: StoredBook, pageIds: string[]): number {
  const at = pageIds.indexOf(stored.pageIds?.[stored.lastPage ?? 0] ?? "");
  return at >= 0 ? at : resumePage(stored.lastPage, pageIds.length);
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
  putBook: (book: object | null, pages: readonly object[]) => atomic((b, p) => { for (const page of pages) p.put(page); if (book) b.put(book); }),
  /**
   * Store changed pages and, if given, their book record in one transaction: all of them or none. A page
   * keeps the check another tab has put on the very text that was changed: the same stored revision, from the
   * same recognition. Returns for each page what became of it.
   * A stored book stays open where it is, unless `place` names another page: where the record says it is open
   * may be older than what another tab has stored.
   */
  saveBook: async <R extends StoredPage, B extends StoredBook>(book: B | null, changes: readonly PageChange<R>[], place?: { pageId: string; updated: number }): Promise<PageOutcome<R>[]> => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(["books", "pages"], "readwrite"), pages = tx.objectStore("pages");
      const outcomes: PageOutcome<R>[] = [];
      let failure: unknown;
      const attempt = (step: () => void) => { try { step(); } catch (e) { failure ??= e; tx.abort(); } };
      tx.oncomplete = () => resolve(outcomes);
      tx.onabort = () => reject(failure || tx.error);
      attempt(() => {
        if (book) {
          const books = tx.objectStore("books"), r = books.get(book.id) as IDBRequest<StoredBook | undefined>;
          r.onsuccess = () => attempt(() => {
            const pageIds = book.pageIds ?? [], at = place ? pageIds.indexOf(place.pageId) : -1;
            const lastPage = at >= 0 ? at : r.result ? samePlace(r.result, pageIds) : book.lastPage;
            books.put({ ...book, lastPage, updated: place ? Math.max(place.updated, book.updated ?? 0) : book.updated });
          });
        }
        changes.forEach(({ page, base, ifCurrent }, i) => {
          const r = pages.get(page.id!) as IDBRequest<R | undefined>;
          r.onsuccess = () => attempt(() => {
            const stored = r.result, current = revisionOf(stored) === base;
            if (ifCurrent && !current) { outcomes[i] = { newer: stored && !stored.deleted ? stored : null }; return; }
            const checked = current && stored?.checked && stored.recognition === page.recognition;
            const saved = checked ? { ...page, checked: true } : page;
            pages.put(saved); outcomes[i] = { page: saved };
          });
        });
      });
    });
  },
  /** Delete these pages and, if given, their book in one transaction: all of them or none. */
  remove: (pageIds: readonly string[], bookId?: string) => atomic((b, p) => { for (const id of pageIds) p.delete(id); if (bookId) b.delete(bookId); }),
  /** One stored page. */
  page: <T>(id: string) => run("pages", "readonly", (o) => o.get(id) as IDBRequest<T | undefined>),
  /**
   * Save where a book was left and that a page was checked, each if given, on the records as they are stored now:
   * nothing else in them changes, and nothing is created. Only a book stored without a page list gets the given one. A page counts as checked only if its stored revision
   * is still the given one. Otherwise returns what is stored instead, or null if the page was deleted.
   */
  keepPlace: async <T>(
    bookId: string, place: { pageId: string; updated: number; pageIds?: string[] } | undefined, check?: { id: string; revision: string | undefined },
  ): Promise<T | null | undefined> => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(["books", "pages"], "readwrite"), books = tx.objectStore("books"), pages = tx.objectStore("pages");
      const b = books.get(bookId), left = pages.get(place?.pageId ?? ""), checked = pages.get(check?.id ?? "");
      let newer: T | null | undefined;
      // Requests finish in order, so the last one finds the others done.
      checked.onsuccess = () => {
        const book = b.result, isPage = (r: typeof left) => !!book && r.result?.bookId === bookId && !r.result.deleted;
        if (book && place) {
          // A page the list has lost is a page of the book all the same (openBook shows it at the end).
          const list: string[] = book.pageIds?.length ? book.pageIds : place.pageIds ?? [];
          const pageIds = list.includes(place.pageId) || !isPage(left) ? list : [...list, place.pageId];
          const at = pageIds.indexOf(place.pageId);
          books.put({ ...book, pageIds, lastPage: at < 0 ? book.lastPage : at, updated: place.updated });
        }
        if (!check) return;
        if (!isPage(checked)) newer = null;
        else if (revisionOf(checked.result) !== check.revision) newer = checked.result;
        else pages.put({ ...checked.result, checked: true });
      };
      tx.oncomplete = () => resolve(newer);
      tx.onabort = () => reject(tx.error);
    });
  },
  put: <T>(store: StoreName, value: T) => run(store, "readwrite", (o) => o.put(value)),
  del: (store: StoreName, key: string) => run(store, "readwrite", (o) => o.delete(key)),
  all: <T>(store: StoreName) => run(store, "readonly", (o) => o.getAll() as IDBRequest<T[]>),
  pagesOf: <T>(bookId: string) => run("pages", "readonly", (o) => o.index("book").getAll(bookId) as IDBRequest<T[]>),
};
