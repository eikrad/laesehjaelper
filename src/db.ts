// Browser storage for books and pages (IndexedDB). Data stays on the device.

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

/** A stored record's revision; "" for one stored before pages had revisions, undefined when nothing is stored. */
const revisionOf = (stored: { revision?: string } | undefined) => stored && (stored.revision ?? "");

export const DB = {
  /** Compare and replace in one transaction: another tab's edits and deletions always win. */
  replacePage: async <T extends { id: string; revision?: string }>(page: T, expectedRevision: string | undefined): Promise<boolean> => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction("pages", "readwrite"), store = tx.objectStore("pages");
      let replaced = false;
      const r = store.get(page.id);
      r.onsuccess = () => {
        if (!r.result || revisionOf(r.result) !== (expectedRevision ?? "")) return;
        store.put(page); replaced = true;
      };
      tx.oncomplete = () => resolve(replaced);
      tx.onabort = () => reject(tx.error);
    });
  },
  /** Store pages and, if given, their book record in one transaction: all of them or none. */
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
   * Go on in a book that another tab may have changed: in one transaction, put its position on the stored
   * book record (or on `held`, a record not stored yet) and store pages of that book whose stored revision
   * still is the `known` one (as from revisionOf). Every other page is left alone: returns, by ID, what is
   * stored instead, or null for a page that was deleted.
   */
  resumeBook: async <T extends { id?: string; revision?: string }>(
    bookId: string, held: { pageIds: string[] } | null, position: { pageId: string; updated: number }, pages: readonly { record: T; known: string | undefined }[],
  ): Promise<Map<string, T | null>> => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(["books", "pages"], "readwrite"), books = tx.objectStore("books"), store = tx.objectStore("pages");
      const newer = new Map<string, T | null>();
      const b = books.get(bookId);
      b.onsuccess = () => {
        const book = held ?? b.result, ids: string[] = book?.pageIds ?? [], at = ids.indexOf(position.pageId);
        if (book) books.put({ ...book, ...(at < 0 ? {} : { lastPage: at }), updated: position.updated });
        for (const { record, known } of pages) {
          const id = record.id!, r = store.get(id);
          r.onsuccess = () => {
            if (!ids.includes(id)) newer.set(id, null);
            else if (revisionOf(r.result) !== known) newer.set(id, r.result ?? null);
            else store.put(record);
          };
        }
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
