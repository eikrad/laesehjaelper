// Storing changes to a book under the rules of src/bookchange.ts (#285). Every function is one transaction,
// so that no other tab comes between reading and writing. Its end decides the answer, never a single
// request: a transaction can still be given up after its last request has succeeded.

import { type Action, type Applied, type BookRow, needsAllRows, type Options, type Outcome, project, type Row, same, type Stored } from "./bookchange";
import { openDatabase, revisionOf } from "./db";
import type { DeletedMark } from "./page-undo";

/** `seen`: the mark of the stored place, null if there is none. */
export type Written = Exclude<Outcome, Applied> | (Applied & { seen: string | null });

/** Nothing was stored. `seen` is missing if the device could not even be read. */
export class NotStored extends Error {
  seen?: string | null;
}

/** What to do with the stored book that was read. */
interface Step<T> { answer: T; put?: readonly Row[]; remove?: readonly string[]; book?: BookRow; removeBook?: boolean }

/** Read a book with all its pages (`ids`: only those), decide, and write, in one transaction. */
async function change<T>(bookId: string, ids: readonly string[], all: boolean, decide: (stored: Stored) => Step<T>): Promise<T> {
  let seen: string | null | undefined, cause: unknown;
  const notStored = (error: unknown) => Object.assign(new NotStored("The device did not store a change to a book", { cause: error }), { seen });
  const d = await openDatabase().catch(e => { throw notStored(e); });
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction, step: Step<T>;
    try { tx = d.transaction(["books", "pages"], "readwrite"); } catch (e) { reject(notStored(e)); return; }
    const books = tx.objectStore("books"), pages = tx.objectStore("pages"), rows = new Map<string, Row>();
    const take = (r: Row | undefined) => { if (r) rows.set(r.id, r); };
    if (all) { const own: IDBRequest<Row[]> = pages.index("book").getAll(bookId); own.onsuccess = () => own.result.forEach(take); }
    for (const id of new Set(ids)) { const page: IDBRequest<Row | undefined> = pages.get(id); page.onsuccess = () => take(page.result); }
    // Requests finish in order, so the last one finds the others done.
    const book: IDBRequest<BookRow | undefined> = books.get(bookId);
    book.onsuccess = () => {
      seen = book.result?.placeMark ?? null;
      try {
        step = decide({ book: book.result, rows });
        for (const id of step.remove ?? []) pages.delete(id);
        for (const row of step.put ?? []) pages.put(row);
        if (step.book) books.put(step.book);
        if (step.removeBook) books.delete(bookId);
      } catch (e) { cause = e; tx.abort(); }
    };
    tx.oncomplete = () => resolve(step.answer);
    tx.onabort = () => reject(notStored(cause ?? tx.error));
  });
}

/** Store a change, or as much of it as can be stored now. Rejects with `NotStored` if the device stored nothing. */
export const write = (a: Action, o: Options): Promise<Written> =>
  change<Written>(o.bookId, [...a.pages.keys(), ...o.place ? [o.place.pageId] : []], needsAllRows(a), stored => {
    const r = project(stored, a, o);
    if (r.outcome !== "stored") return { answer: r };
    return { answer: { ...r, seen: stored.book?.placeMark ?? null }, book: r.book, put: r.put, remove: r.remove };
  });

/**
 * Remove a page whose Undo has ended, only with exactly the mark of that deletion: another tab may have brought
 * it back. Returns whether it is gone. No change to the content, so the revision stays.
 */
export const purge = (bookId: string, id: string, mark: DeletedMark): Promise<boolean> =>
  change(bookId, [id], false, ({ rows }) => {
    const row = rows.get(id), ended = row?.bookId === bookId && same(row.deleted, mark);
    return { answer: !row || ended, remove: ended ? [id] : [] };
  });

/** Delete a book with every page of it, unless it has changed since `known`. */
export const removeBook = (bookId: string, known: string | undefined): Promise<"stored" | "gone" | "changed"> =>
  change(bookId, [], true, ({ book, rows }) => {
    if (!book) return { answer: "gone" };
    if (revisionOf(book) !== known) return { answer: "changed" };
    return { answer: "stored", remove: [...rows.keys()], removeBook: true };
  });

/** A book as it is stored, with its pages. */
export async function read(bookId: string): Promise<Stored> {
  const tx = (await openDatabase()).transaction(["books", "pages"]);
  const book: IDBRequest<BookRow | undefined> = tx.objectStore("books").get(bookId), rows: IDBRequest<Row[]> = tx.objectStore("pages").index("book").getAll(bookId);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve({ book: book.result, rows: new Map(rows.result.map(r => [r.id, r])) });
    tx.onabort = () => reject(tx.error);
  });
}

/** The revision a book has now, "" for one from before books had revisions, undefined if it is gone. */
export async function revision(bookId: string): Promise<string | undefined> {
  const tx = (await openDatabase()).transaction("books"), book: IDBRequest<BookRow | undefined> = tx.objectStore("books").get(bookId);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(revisionOf(book.result));
    tx.onabort = () => reject(tx.error);
  });
}
