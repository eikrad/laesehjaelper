// Tabs with the same stored books, for the tests of src/sessions.ts.
import { expect } from "vitest";
import { action, type Action, type PageChange, type Row, type Unchecked } from "../../src/bookchange";
import * as storage from "../../src/bookstorage";
import type { DeletedMark } from "../../src/page-undo";
import { createSessions, type Session, type View } from "../../src/sessions";
import type { Input } from "../../src/typed";

let count = 0;
export const uid = () => `u${++count}`;
export const newMark = (): DeletedMark => ({ until: ++count, index: 0 });

/** Holds whoever waits for it, once closed. */
export function gate() {
  let opened: Promise<void> | null = null, open = () => {};
  return {
    close() { opened = new Promise(r => { open = () => { opened = null; r(); }; }); },
    open: () => open(),
    pass: async () => { if (opened) await opened; },
    /** Whether anyone has come to the closed gate. */
    reached: 0,
  };
}

/** A picture that is still a canvas: only the tab's encoder makes a file of it. */
export interface Canvas { drawn: string }
export const canvas = (drawn: string): Canvas => ({ drawn });
/** The text in a stored picture. */
export const seenIn = async (picture: unknown) => (picture instanceof Blob ? picture.text() : picture);

/** One tab: its own sessions over the shared device, with an encoder and reads that can be held or fail. */
export function tab() {
  const encoder = Object.assign(gate(), { broken: false, fails: false }), reading = gate();
  const told = { newer: [] as Row[], notReady: [] as string[], failed: 0, changed: 0 };
  const sessions = createSessions({
    store: { ...storage, async read(id) { const got = await storage.read(id); reading.reached++; await reading.pass(); return got; } },
    async encode(picture) {
      encoder.reached++; await encoder.pass();
      if (encoder.fails) throw new Error("Out of memory");
      return encoder.broken ? null : new Blob([(picture as Canvas).drawn]);
    },
    uid, now: () => ++count, failed: () => { told.failed++; }, newer: (_id, row) => { told.newer.push(row); }, changed: () => { told.changed++; }, notReady: (_id, ids) => { told.notReady.push(ids.join()); }, notTold: e => { throw e; },
  });
  /** Open a book that must open. */
  async function open(bookId: string, load = false): Promise<{ session: Session; view: View }> {
    const opened = await sessions.open(bookId, { load });
    if (opened.state !== "open") throw new Error(`Not opened: ${opened.state}`);
    return opened;
  }
  return { sessions, encoder, reading, told, open, session: async (bookId: string, load = false) => (await open(bookId, load)).session };
}

/** A stored book of these pages. A name with "?" waits for the recognition "r1". Page IDs start with the book's ID. */
export async function book(...names: string[]) {
  const id = `book${++count}`, pageId = (name: string) => `${id} ${name}`, ids = names.map(n => pageId(n.replace("?", "")));
  const pages = new Map<string, PageChange>(names.map((n, i) => [ids[i], n.endsWith("?")
    ? { data: { status: "wait", recognition: "r1", text: "" }, pictures: { inputBlob: new Blob([`crop ${n}`]), cleanBlob: null } }
    : { data: { status: "done", recognition: "r1", text: `stored ${n}` }, pictures: { inputBlob: new Blob([`crop ${n}`]), cleanBlob: new Blob([`background ${n}`]) } }]));
  const r = await storage.write(action({ list: ids, pages, covers: new Map([[ids[0], `cover ${names[0]}`]]), details: new Map([["title", { value: "Title" }], ["lang", { value: "da" }]]) }),
    { bookId: id, known: undefined, next: `first ${id}`, isNew: () => true });
  expect(r.outcome).toBe("stored");
  /** What is stored now, in short: `*` a deleted page, `+` a checked one. */
  const now = async () => {
    const { book: b, rows } = await storage.read(id), name = (p: string) => p.slice(id.length + 1);
    return {
      title: b?.title, lang: b?.lang, list: b?.pageIds?.map(name).join(" "), at: b && name(b.pageIds![b.lastPage!]), cover: b?.cover,
      pages: Object.fromEntries([...rows.values()].map(p => [name(p.id), `${p.text || p.status}${p.deleted ? "*" : ""}${p.checked ? "+" : ""}`])),
    };
  };
  return { id, ids, page: pageId, now, row: async (name: string) => (await storage.read(id)).rows.get(pageId(name)) };
}

export function pageChange(text: string, more?: Partial<Unchecked>, data?: object): Unchecked;
export function pageChange(text: string, more: Partial<PageChange>, data?: object): PageChange;
export function pageChange(text: string, more: Partial<PageChange> = {}, data: object = {}): PageChange { return { data: { status: "done", recognition: "r1", text, ...data }, ...more }; }
export const edit = (id: string, change: Unchecked | string, more: Partial<Action<Unchecked>> = {}) =>
  action({ pages: new Map([[id, typeof change === "string" ? pageChange(change) : change]]), ...more });
export const title = (value: string, ...inputs: Input[]) => action({ details: new Map([["title", { value, inputs }]]) });
export const marks = (id: string, from: DeletedMark | null, to: DeletedMark | null, list: string[]) => action({ list, marks: new Map([[id, { from, to }]]) });
/** A new photo, not recognised yet. */
export const photo = (id: string, list: string[], drawn = "new photo", lang?: string) => action({
  list, pages: new Map([[id, pageChange("", { pictures: { inputBlob: canvas(drawn) } }, { status: "wait", recognition: id, ...(lang ? { lang } : {}) })]]),
  covers: new Map([[id, `cover ${drawn}`]]), ...(lang ? { details: new Map([["lang", { value: lang, page: id }]]) } : {}),
});
