// What a change does to a stored book when several tabs may have it open (#285): pure, without storage
// and without a browser. `compose` makes one change of two, `project` works out what the device holds
// after a change. The same function decides what is written and what a tab shows on opening a book, so
// there is no second set of rules for the screen.
//
// Content is everything an adult makes. It is stored only on the book revision it was made from, and gives
// the book a new one if it makes a difference. No content are the first result of a recognition, which may
// only fill a page that still waits for it, and the place where the book opens.

import { resumePage } from "./bookshelf";
import { revisionOf } from "./db";
import type { DeletedMark } from "./page-undo";
import type { Input } from "./typed";

export type Fields = Readonly<Record<string, unknown>>;

/** A stored page. */
export interface Row extends Fields {
  id: string;
  bookId: string;
  status?: string;
  /** Which recognition the text comes from; missing in older books. */
  recognition?: string;
  checked?: boolean;
  deleted?: DeletedMark;
}
/** A stored book. */
export interface BookRow extends Fields {
  id: string;
  /** New with every change to the content; missing in older books, which counts as "". */
  revision?: string;
  pageIds?: string[];
  lastPage?: number;
  /** Names the choice that set the place, so that a choice stored late can tell whether anyone has chosen since. */
  placeMark?: string;
  cover?: string | null;
  updated?: number;
}

/** The fields of a page that hold pictures. */
export const PICTURES = ["inputBlob", "photoBlob", "cleanBlob"] as const;
/** What a recognition makes. These fields belong together: a text fits only the background it was removed from. */
export const RESULT: ReadonlySet<string> = new Set(["status", "text", "rawText", "paras", "workW", "workH", "manualEdits", "cleanBlob"]);

/** A page as it was when saving was asked for. */
export interface PageChange {
  /** The whole record without its pictures and its deletion mark. */
  data: Fields & { status?: string; recognition?: string; checked?: boolean };
  /** Pictures by field; one that is not named stays as stored. */
  pictures?: Readonly<Record<string, object | null>>;
  /** Made by recognition: it may only fill a page that still waits for it. */
  result?: boolean;
  /** An adult has compared exactly this text with the photo. */
  check?: boolean;
  /** The typed texts this change contains. */
  inputs?: readonly Input[];
  /** Set by `compose`: the result in this change. What it alone made is not an adult's change. */
  fill?: PageChange;
}
/** A change that is no check: one that may wait for a later try. */
export type Unchecked = PageChange & { check?: never };
/** From the mark expected on the device (null: none) to the one wanted; "gone" removes the page for good. */
export interface MarkChange { from: DeletedMark | null; to: DeletedMark | "gone" | null }
/** A field of the book. With `page`, it is stored only together with that page's change, as the language of a new photo is. */
export interface Detail { value: unknown; page?: string; inputs?: readonly Input[] }

export interface Action<P = PageChange> {
  /** One assignment per field: the latest one asked for counts, whichever page it came with. */
  details: ReadonlyMap<string, Detail>;
  /** The wanted order; only for changes to the list. */
  list?: readonly string[];
  /** For pages that may become the first one: the cover made from the page's picture in this change; null: it has a new picture, but no cover could be made. */
  covers: ReadonlyMap<string, string | null>;
  pages: ReadonlyMap<string, P>;
  marks: ReadonlyMap<string, MarkChange>;
}
/** `seen`: the place mark on the device when the choice was made (null: none). `always`: it is being made now. */
export interface Place { pageId: string; id: string; seen?: string | null; always?: boolean }

export interface Stored { book?: BookRow; rows: ReadonlyMap<string, Row> }
export interface Options {
  bookId: string;
  /** The revision the change was made from; undefined for a book the device has never had. */
  known: string | undefined;
  /** The revision to give the book if its content changes. */
  next: string;
  /** Whether the device has never confirmed this page: only such a page may be created. */
  isNew(id: string): boolean;
  /** Pages whose pictures could not be made ready. */
  unready?: ReadonlySet<string>;
  place?: Place;
  /** The pages in the order they were opened in, for a book stored without a list. */
  openedIds?: readonly string[];
  /**
   * For the screen: `rows` has every page, and the book comes with exactly the pages there are, also if its
   * stored list is damaged. That alone is no difference to store.
   */
  view?: boolean;
  updated?: number;
}
export type Outcome = { outcome: "changed" | "deleted" } | Applied;
export interface Applied {
  outcome: "stored";
  /** What to write; missing or empty where nothing differs. */
  book?: BookRow;
  put: Row[];
  remove: string[];
  /** The book's new revision, only if an adult's change made a difference. */
  revision?: string;
  /** What still waits: `a` itself if nothing could be stored. */
  left: Action;
  placed: "yes" | "no" | "late";
  /** Finished pages on the device that a result came too late for. */
  newer: Row[];
  /** The book's pages as they are afterwards. */
  rows: Map<string, Row>;
  list: string[];
}

export const action = <P extends PageChange = Unchecked>(parts: Partial<Action<P>>): Action<P> => ({ details: new Map(), covers: new Map(), pages: new Map(), marks: new Map(), ...parts });
export const nothing = action({});
export const isEmpty = (a: Action) => !a.list && a.details.size + a.covers.size + a.pages.size + a.marks.size === 0;
export const isContent = (a: Action) => !!a.list || a.details.size + a.covers.size + a.marks.size > 0 || [...a.pages.values()].some(p => !p.result);
/** Changes to the list or to marks need all pages of the book, others only those they name. */
export const needsAllRows = (a: Action) => !!a.list || a.marks.size > 0;

const isObject = (v: unknown): v is Fields => Array.isArray(v) || Object.prototype.toString.call(v) === "[object Object]";
const isBlank = (v: unknown) => v === undefined || v === null || v === "";
/** Equal for whoever reads the records: older ones leave out what newer ones store empty. Pictures are equal only to themselves. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b || (isBlank(a) && isBlank(b))) return true;
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => same(a[k], b[k]));
}
const without = (fields: Fields, ...names: string[]) => Object.fromEntries(Object.entries(fields).filter(([k]) => !names.includes(k)));
/** A page's own revision is from older versions of the app and says nothing any more. */
const samePage = (a: Row | undefined, b: Row | undefined) => a === b || (!!a && !!b && same(without(a, "revision"), without(b, "revision")));

/**
 * How a change meets the page as it is, on the device or in earlier waiting work. A result only fills a page
 * that waits for it. An adult's change made while the page waited leaves a result of the same recognition
 * alone, which another tab may have stored meanwhile. Any other change brings the page as it was asked for.
 */
function meeting(there: { status?: string; recognition?: string }, p: PageChange): "all" | "result only" | "all but result" | "nothing" {
  const attempt = there.recognition === p.data.recognition, finished = there.status === "done";
  if (p.result) return attempt && !finished ? "result only" : "nothing";
  return attempt && finished && p.data.status !== "done" ? "all but result" : "all";
}
/** The fields that a change brings to a page. */
const brought = <V>(fields: Readonly<Record<string, V>>, how: ReturnType<typeof meeting>): Readonly<Record<string, V>> =>
  how === "all" ? fields : Object.fromEntries(Object.entries(fields).filter(([k]) => RESULT.has(k) === (how === "result only")));

/** Two changes as one: the later one wins, page by page and field by field, and nothing of the earlier one is lost. A check is never the earlier one: it does not wait. */
export function compose(older: Action, newer: Action): Action {
  const pages = new Map(older.pages), marks = new Map(older.marks);
  for (const [id, p] of newer.pages) {
    const o = pages.get(id), how = o && meeting(o.data, p);
    if (!o || !how) { pages.set(id, p); continue; }
    if (how === "nothing") continue;
    pages.set(id, {
      data: how === "all" ? p.data : { ...o.data, ...brought(p.data, how) },
      pictures: { ...o.pictures, ...brought(p.pictures ?? {}, how) },
      result: false, check: p.check, inputs: [...o.inputs ?? [], ...p.inputs ?? []],
      fill: p.result ? p : o.result ? o : o.fill,
    });
  }
  for (const [id, m] of newer.marks) {
    const from = marks.has(id) ? marks.get(id)!.from : m.from;
    if (same(from, m.to)) marks.delete(id); else marks.set(id, { from, to: m.to });
  }
  return { details: new Map([...older.details, ...newer.details]), list: newer.list ?? older.list, covers: new Map([...older.covers, ...newer.covers]), pages, marks };
}

/** The typed texts in a change. */
export const inputsOf = (a: Action) => [...a.details.values(), ...a.pages.values()].flatMap(part => part.inputs ?? []);

/** The page record after a change; `row` is the stored one. A page never changes its own deletion mark. */
function pageAfter(row: Row | undefined, p: PageChange, id: string, bookId: string): Row {
  const how = row ? meeting(row, p) : "all", { checked: seen, ...data } = p.data;
  const kept = how === "all" ? Object.fromEntries(PICTURES.filter(k => row && k in row).map(k => [k, row![k]])) : without(row!, "checked", "revision");
  const checked = row ? (!!p.check && how === "all" && data.status === "done") || (!!row.checked && row.recognition === data.recognition) : seen || p.check;
  return { ...kept, ...brought(data, how), ...brought(p.pictures ?? {}, how), ...(checked ? { checked: true } : {}), ...(row?.deleted ? { deleted: row.deleted } : {}), id, bookId };
}
const marked = (row: Row, mark: DeletedMark | null): Row => ({ ...without(row, "deleted"), id: row.id, bookId: row.bookId, ...(mark ? { deleted: mark } : {}) });
const pick = <V>(from: ReadonlyMap<string, V>, wanted: (key: string, value: V) => boolean) => new Map([...from].filter(([k, v]) => wanted(k, v)));

/** What `a` makes of the stored book. Nothing is written here, and nothing given is changed. */
export function project({ book, rows }: Stored, a: Action, o: Options): Outcome {
  const adult = isContent(a), whole = needsAllRows(a) || !!o.view, unready = o.unready ?? new Set<string>();
  const nothingStored = (left: Action): Applied =>
    ({ outcome: "stored", book: o.view && book ? { ...book, pageIds: [], lastPage: 0 } : undefined, revision: undefined, put: [], remove: [], left, placed: "no", newer: [], rows: new Map(rows), list: (book?.pageIds ?? []).filter(id => !whole || isLive(rows.get(id))) });
  const isLive = (r: Row | undefined) => r?.bookId === o.bookId && !r.deleted;
  if (adult && revisionOf(book) !== o.known) return { outcome: book ? "changed" : "deleted" };
  if (!book && !(adult && a.list)) return nothingStored(adult ? a : nothing);

  // One final row per page. `filled` is the stored book with the results in this change, but nothing an adult made.
  const final = new Map(rows), filled = new Map(rows), newer: Row[] = [];
  const leftPages = new Map<string, PageChange>(), leftMarks = new Map<string, MarkChange>();
  for (const [id, p] of a.pages) {
    if (a.marks.get(id)?.to === "gone") continue;   // Else a waiting picture would create the page again.
    const row = rows.get(id);
    const foreign = !!row && row.bookId !== o.bookId;
    if (p.result && (!row || foreign || meeting(row, p) === "nothing")) {
      if (row && !foreign && row.recognition === p.data.recognition && revisionOf(book) === o.known) newer.push(row);
      continue;
    }
    if (foreign) return { outcome: "changed" };
    if (!row && !(o.isNew(id) && a.list)) return { outcome: "changed" };
    if (unready.has(id)) { leftPages.set(id, p); continue; }
    final.set(id, pageAfter(row, p, id, o.bookId));
    const fill = p.result ? p : p.fill;
    if (row && fill && meeting(row, fill) !== "nothing") filled.set(id, pageAfter(row, fill, id, o.bookId));
  }
  for (const [id, m] of a.marks) {
    const row = final.get(id);
    if (!row && leftPages.has(id)) { leftMarks.set(id, m); continue; }
    if (!row && m.to === "gone") continue;
    if (!row || row.bookId !== o.bookId || !same(row.deleted, m.from)) return { outcome: "changed" };
    if (m.to === "gone") final.delete(id); else final.set(id, marked(row, m.to));
  }
  // Never a book without a page: deletions then wait for the page that is to take over.
  if (whole && ![...final.values()].some(isLive)) {
    for (const [id, m] of a.marks) {
      const row = final.get(id) ?? rows.get(id), p = a.pages.get(id);
      if (m.to === null || !row) continue;
      leftMarks.set(id, m); final.set(id, marked(row, m.from));
      if (m.to === "gone" && p) leftPages.set(id, p);
    }
    if (![...final.values()].some(isLive)) return nothingStored(a);
  }

  // List, cover and place come from the rows that are really stored, never from the screen.
  const before = book?.pageIds?.length ? book.pageIds : [...o.openedIds ?? []];
  let list = whole ? [...new Set([...a.list ?? before, ...before, ...final.keys()])].filter(id => isLive(final.get(id))) : before;
  const firstBefore = whole ? before.find(id => isLive(rows.get(id))) : before[0], first = list[0];
  const made = leftPages.has(first) ? undefined : a.covers.get(first);
  const cover = (made === undefined && first === firstBefore ? book?.cover : made) ?? null;
  const waits = (d: Detail) => d.page !== undefined && leftPages.has(d.page);
  let result: BookRow = { ...book, id: o.bookId };
  const at = list.indexOf(before[book?.lastPage ?? 0]);
  const pages = whole ? { pageIds: list, lastPage: at < 0 ? resumePage(book?.lastPage, list.length) : at } : {};
  if (adult) Object.assign(result, Object.fromEntries([...a.details].filter(([, d]) => !waits(d)).map(([k, d]) => [k, d.value])), { cover });
  Object.assign(result, pages);

  // Only what differs is written, and only an adult's difference makes a new revision.
  const remove = [...rows.keys()].filter(id => !final.has(id));
  const content = (b: BookRow | undefined) => without(b ?? {}, "revision", "pageIds", "lastPage", "placeMark", "updated");
  const differs = !book || remove.length > 0 || !same(content(book), content(result)) || (needsAllRows(a) && !same(before, list)) || [...final].some(([id, r]) => !samePage(r, filled.get(id)));
  if (differs) result.revision = o.next; else result = { ...book, id: o.bookId, ...(o.view ? pages : {}) };
  let placed: Applied["placed"] = "no";
  if (o.place && isLive(final.get(o.place.pageId))) {
    if (o.place.always || o.place.seen === (book?.placeMark ?? null)) {
      if (!list.includes(o.place.pageId)) list = [...list, o.place.pageId];
      Object.assign(result, { pageIds: list, lastPage: list.indexOf(o.place.pageId), placeMark: o.place.id });
      placed = "yes";
    } else placed = "late";
  }
  const listWaits = leftMarks.size > 0 || [...leftPages.keys()].some(id => !rows.has(id));
  return {
    outcome: "stored", placed, newer, remove, rows: final, list,
    put: [...final].filter(([id, r]) => !samePage(r, rows.get(id))).map(([, r]) => r),
    book: differs || placed === "yes" ? { ...result, updated: Math.max(book?.updated ?? 0, o.updated ?? 0) } : o.view ? result : undefined,
    revision: differs ? o.next : undefined,
    left: {
      details: pick(a.details, (_, d) => waits(d)), covers: pick(a.covers, id => leftPages.has(id)), pages: leftPages, marks: leftMarks,
      ...(listWaits && a.list ? { list: a.list } : {}),
    },
  };
}
