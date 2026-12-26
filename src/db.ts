// The device's database of books and pages (IndexedDB). Data stays on the device. Changes: src/bookstorage.ts.

let dbp: Promise<IDBDatabase> | null = null;

export function openDatabase(): Promise<IDBDatabase> {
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

/** A stored record's revision; "" for one stored before books had revisions, undefined when nothing is stored. */
export const revisionOf = (stored: { revision?: string } | undefined) => stored && (stored.revision ?? "");

/** Every stored book, for the shelf. A single book is read and changed through its session (src/sessions.ts). */
export async function allBooks<T>(): Promise<T[]> {
  const tx = (await openDatabase()).transaction("books"), books = tx.objectStore("books").getAll() as IDBRequest<T[]>;
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(books.result);
    tx.onabort = () => reject(tx.error);
  });
}
