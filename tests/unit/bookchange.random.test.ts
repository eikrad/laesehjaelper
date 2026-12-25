// The rules of src/bookchange.ts on random books and changes, also damaged books. The seeds are fixed.
import { expect, it } from "vitest";
import { type Action, action, type Applied, type BookRow, compose, type Detail, inputsOf, isContent, type MarkChange, type Options, type PageChange, project, type Row, same, type Stored } from "../../src/bookchange";
import type { DeletedMark } from "../../src/page-undo";
import { effort, random, start } from "./random";

const NAMES = ["P", "Q", "R", "S"], ALL = [...NAMES, "N"];
/** What a picture shows. A background shows the result it belongs to, as `workW` does in the text's fields. */
const drawn = new WeakMap<object, string>();
const picture = (what: string) => { const blob = new Blob(); drawn.set(blob, what); return blob; };
const result = (what: string) => ({ workW: what, cleanBlob: picture(what) });
const shown = (r: Row) => JSON.stringify([r.text, r.status, r.recognition, r.workW, r.question ?? null, r.lang ?? null, r.deleted ?? null, !!r.checked, ...["inputBlob", "cleanBlob"].map(k => (r[k] ? drawn.get(r[k] as object) : null))]);
const allShown = (rows: ReadonlyMap<string, Row>) => [...rows].map(([id, r]) => `${id} ${shown(r)}`).sort();

function example(seed: number) {
  const { below, once, pick, shuffled } = random(seed);
  let n = 0;
  const mark = (): DeletedMark => ({ until: ++n, index: 0 }), rows = new Map<string, Row>(), known = once(8) ? pick([undefined, "v0"]) : "v1";
  for (const id of NAMES) if (!once(4)) {
    const done = !once(3), { workW, cleanBlob } = result(`stored ${id}`);
    rows.set(id, {
      id, bookId: once(40) ? "other" : "b", status: done ? "done" : "wait", recognition: pick([undefined, "r1"]), text: done ? `stored ${id}` : "", inputBlob: picture(`crop ${id}`),
      ...(done ? { workW, cleanBlob } : {}), ...(done && once(3) ? { checked: true } : {}), ...(once(4) ? { deleted: mark() } : {}),
    });
  }
  const live = [...rows.values()].filter(r => r.bookId === "b" && !r.deleted).map(r => r.id), damaged = once(6);
  const pageIds = damaged ? [...live, "X"].filter(() => !once(3)) : shuffled(live);
  const book: BookRow | undefined = once(12) ? undefined : { id: "b", title: "T", lang: "da", revision: "v1", pageIds: damaged && once(3) ? undefined : pageIds, lastPage: below(4), placeMark: pick([undefined, "m1"]), cover: `cover ${pageIds[0]}`, updated: 3 };
  if (!book) rows.clear();

  // A tab goes on from what it did before: later changes are made on the page as that tab has it.
  const mine = new Map<string, { status: string; recognition?: string; text: string; workW?: string; cleanBlob: Blob | null }>();
  for (const id of ALL) {
    const r = rows.get(id);
    mine.set(id, r && !once(8) ? { status: r.status!, recognition: r.recognition, text: r.text as string, workW: r.workW as string | undefined, cleanBlob: (r.cleanBlob as Blob) ?? null } : { status: "wait", recognition: pick([undefined, "r1"]), text: "", cleanBlob: null });
  }
  const parts: Action[] = [], marksNow = new Map([...rows].map(([id, r]) => [id, r.deleted ?? null])), gone = new Set<string>();
  let created = false;
  for (let i = 0; i <= below(5); i++) {
    const pages = new Map<string, PageChange>(), marks = new Map<string, MarkChange>(), details = new Map<string, Detail>(), covers = new Map<string, string>();
    let id = pick(ALL), listed = false;
    const what = pick(["title", "language", "edit", "result", "delete", "undo", "end", "photo", "restart", "check", "move", "add"]), page = () => mine.get(id)!;
    const now = (more: Partial<PageChange> = {}) => { const { cleanBlob, ...data } = page(); pages.set(id, { data, ...more, pictures: { cleanBlob, ...more.pictures } }); };
    if (gone.has(id)) continue;   // Nothing changes a page after its Undo has ended.
    if (what === "title") details.set("title", { value: pick(["T", "T2"]), inputs: [{ field: "title", text: `${i}` }] });
    if (what === "language") details.set("lang", { value: pick(["da", "de", "en"]) });
    if (what === "edit") { Object.assign(page(), { text: once(4) ? page().text : `edit ${i}`, status: "done" }); now({ inputs: [{ field: "text", page: id, text: `${i}` }] }); }
    if (what === "result" && page().status === "wait") { Object.assign(page(), { status: "done", text: `result ${i}`, ...result(`result ${i}`) }); now({ result: true }); }
    if (what === "check" && page().status === "done") now({ check: true });
    if (what === "photo" || what === "restart") {
      const lang = pick(["da", "de", "en"]);
      Object.assign(page(), { status: "wait", text: "", recognition: `r ${i}`, workW: undefined, cleanBlob: null });
      now(what === "photo" ? { pictures: { inputBlob: picture(`photo ${i}`) } } : {});
      if (what === "photo") covers.set(id, `cover ${i}`);
      if (once(2)) details.set("lang", { value: lang, page: id });
    }
    if (what === "add") { id = "N"; if (gone.has(id)) continue; now({ pictures: { inputBlob: picture("N") } }); covers.set("N", "cover N"); listed = true; created = true; }
    if (what === "delete" || what === "undo" || what === "end") {
      const from = rows.has(id) && once(12) ? mark() : marksNow.get(id) ?? null, to = what === "delete" ? mark() : what === "undo" ? null : "gone";
      if (what === "delete" ? from : !from) continue;
      marks.set(id, { from, to }); marksNow.set(id, to === "gone" ? null : to); listed = true;
      if (to === "gone") gone.add(id);
    }
    if (what === "move") listed = true;
    const list = shuffled(ALL.filter(x => !once(5) && (x !== "N" || created) && !gone.has(x)));
    parts.push(action({ pages, marks, details, covers, ...(listed ? { list } : {}) }));
    if ([...pages.values()].some(p => p.check)) break;   // A check never waits, so nothing is added to one.
  }
  const place = once(2) ? { pageId: pick(ALL), id: "m2", ...(once(2) ? { always: true } : { seen: pick([null, "m1"]) }) } : undefined;
  const a = parts.reduce(compose, action({})), unready = new Set([...a.pages].filter(([, p]) => p.pictures?.inputBlob && once(2)).map(([id]) => id));
  const options: Options = { bookId: "b", known: book || once(2) ? known : undefined, next: "v2", isNew: id => id === "N", unready, place, openedIds: live, updated: 5 };
  return { stored: { book, rows } as Stored, parts, a, options, live, damaged };
}

const counted = new Map<string, number>();
const seen = (what: string) => { counted.set(what, (counted.get(what) ?? 0) + 1); };

function check(seed: number) {
  const { stored, parts, a, options, damaged } = example(seed), { book, rows } = stored, { known, unready, place } = options;
  const given = [allShown(rows), JSON.stringify(book)], r = project(stored, a, options);
  expect([allShown(rows), JSON.stringify(book)], "nothing given is changed").toEqual(given);
  const content = isContent(a);
  if (r.outcome !== "stored") { seen(r.outcome); expect(content, "only content is refused").toBe(true); if (!book && known !== undefined) expect(r.outcome).toBe("deleted"); return; }
  if (content && (book ? book.revision : undefined) !== known) throw new Error("Content from another revision was taken");
  const after = r.rows, nowBook = r.book ?? book, own = [...after.values()].filter(x => x.bookId === "b"), live = own.filter(x => !x.deleted).map(x => x.id);
  const merged = new Map(rows);
  for (const id of r.remove) merged.delete(id);
  for (const row of r.put) merged.set(row.id, row);
  expect(allShown(merged), "what is written gives what is told").toEqual(allShown(after));

  // Rows: only this book's, only new ones created, each mark only by its own change, no check from nowhere.
  for (const row of r.put) {
    const was = rows.get(row.id), c = a.pages.get(row.id);
    if (!was) { seen("created"); expect([row.id, !!a.list, unready!.has("N")]).toEqual(["N", true, false]); } else expect(was.bookId).toBe("b");
    if (!same(was?.deleted, row.deleted)) { seen("mark"); expect(a.marks.get(row.id)?.from ?? null).toEqual(was?.deleted ?? null); }
    if (row.checked && !(was?.checked && was.recognition === row.recognition)) { seen("checked"); expect([c?.check, row.text]).toEqual([true, c?.data.text]); }
    if (was && c && unready!.has(row.id)) expect(shown({ ...row, deleted: undefined }), "a page that waits stays as it is").toBe(shown({ ...was, deleted: undefined }));
    expect(row.status === "done" ? row.workW ?? null : null, "text and background from one result").toBe(row.cleanBlob ? drawn.get(row.cleanBlob as object) : null);
  }
  for (const id of r.remove) { seen("removed"); expect(a.marks.get(id)).toEqual({ from: rows.get(id)!.deleted ?? null, to: "gone" }); }

  // The revision: new only for a difference that an adult made.
  if (r.revision) {
    seen("revision"); expect(content).toBe(true);
    const plain = (b?: BookRow) => ({ ...b, revision: 0, updated: 0, lastPage: 0, placeMark: 0 });
    expect(r.put.length + r.remove.length > 0 || !same(plain(book), plain(nowBook))).toBe(true);
  } else {
    expect(r.remove).toEqual([]);
    for (const row of r.put) { seen("only filled"); const was = rows.get(row.id)!, c = a.pages.get(row.id)!; expect([was.status, row.status, !!(c.result || c.fill)]).toEqual(["wait", "done", true]); }
    if (r.book) { seen("only placed"); expect({ ...r.book, pageIds: 0, lastPage: 0, placeMark: 0, updated: 0 }).toEqual({ ...book, pageIds: 0, lastPage: 0, placeMark: 0, updated: 0 }); }
  }

  // The list, the cover and the place.
  if (r.revision && (a.list || a.marks.size)) {
    seen("list");
    expect(live.length).toBeGreaterThan(0);
    expect([...nowBook!.pageIds!].sort()).toEqual([...live].sort());
    expect(nowBook!.pageIds!.filter(id => a.list?.includes(id)), "in the order asked for").toEqual([...new Set(a.list)].filter(id => live.includes(id)));
    const first = nowBook!.pageIds![0], cover = nowBook!.cover;
    expect(nowBook!.pageIds![nowBook!.lastPage!]).toBeDefined();
    if (cover && cover !== book?.cover) { seen("new cover"); expect([cover, unready!.has(first)]).toEqual([a.covers.get(first), false]); }
    if (cover && cover === book?.cover && !damaged && a.covers.get(first) !== cover) { seen("old cover"); expect(cover).toBe(`cover ${first}`); }
    const at = (book?.pageIds?.length ? book.pageIds : options.openedIds!)[book?.lastPage ?? 0];
    if (r.placed !== "yes" && live.includes(at)) { seen("same place"); expect(nowBook!.pageIds![nowBook!.lastPage!]).toBe(at); }
  }
  if (r.placed === "yes") { seen("placed"); expect(nowBook!.pageIds![nowBook!.lastPage!]).toBe(place!.pageId); expect(live).toContain(place!.pageId); expect(place!.always || place!.seen === (book?.placeMark ?? null)).toBe(true); }

  // On screen: exactly the pages there are, however damaged the stored list is, and nothing to store for that.
  const screen = project(stored, a, { ...options, place: undefined, unready: undefined, view: true });
  if (screen.outcome === "stored" && screen.book && book) {
    const there = [...screen.rows.values()].filter(x => x.bookId === "b" && !x.deleted).map(x => x.id);
    seen("on screen"); expect([...screen.list].sort()).toEqual(there.sort()); expect(screen.book.pageIds).toEqual(screen.list);
    if (there.length) expect(screen.list[screen.book.lastPage!]).toBeDefined();
    const clean = project(stored, action({}), { ...options, place: undefined, view: true }) as Applied;
    expect([clean.put, clean.remove, clean.revision, clean.book!.revision, clean.book!.updated]).toEqual([[], [], undefined, book.revision, book.updated]);
    if (damaged) seen("damaged on screen");
  }

  // What waits: exactly the pages that are not ready, with all that depends on them, or everything.
  if (r.left === a && !(content && !r.put.length && !r.book)) throw new Error("Everything waits although something is stored");
  for (const [id, d] of r.left.details) if (r.left !== a) { seen("detail waits"); expect(r.left.pages.has(d.page!)).toBe(true); expect(id).toBeDefined(); }
  for (const [id, p] of a.pages) if (unready!.has(id) && !p.result && a.marks.get(id)?.to !== "gone") { seen("page waits"); expect(r.left.pages.get(id)).toBe(p); }
  expect(inputsOf(r.left).every(i => inputsOf(a).includes(i))).toBe(true);

  const next = (s: Stored, q: Applied): Stored => ({ book: q.book ?? s.book, rows: q.rows });
  const facts = (s: Stored) => [allShown(s.rows), s.book?.title, s.book?.lang, [...s.book?.pageIds?.length ? s.book.pageIds : options.openedIds!].filter(id => s.rows.has(id) && !s.rows.get(id)!.deleted).sort()];
  // All changes at once are the same as one after the other, also in whether the book has a new revision.
  if (content && !unready!.size && r.left !== a && !r.left.marks.size && parts.length > 1) {
    let s = stored, revision = known, changed = false, whole = true;
    for (const [i, part] of parts.entries()) {
      const q = project(s, part, { ...options, place: undefined, known: revision, next: `w${i}` });
      if (q.outcome !== "stored" || q.left === part || q.left.marks.size) { whole = false; break; }
      s = next(s, q); revision = q.revision ?? revision; changed ||= !!q.revision;
    }
    const atOnce = project(stored, a, { ...options, place: undefined });
    if (whole && atOnce.outcome === "stored") { seen("one by one"); expect(facts(next(stored, atOnce))).toEqual(facts(s)); if (atOnce.revision) expect(changed).toBe(true); }
  }
  // Storing the rest later is the same as storing everything at once.
  if (content && r.left !== a && r.left.pages.size) {
    const first = project(stored, a, { ...options, place: undefined }) as Applied, now = next(stored, first), later = project(now, first.left, { ...options, place: undefined, unready: undefined, known: now.book?.revision, next: "v3" });
    const once = project(stored, a, { ...options, place: undefined, unready: undefined });
    if (later.outcome !== "stored" || once.outcome !== "stored") throw new Error("The rest cannot be stored");
    seen("the rest later"); expect(facts(next(now, later))).toEqual(facts(next(stored, once)));
    if (later.book && once.book) expect(later.list.filter(id => a.list?.includes(id))).toEqual(once.list.filter(id => a.list?.includes(id)));
  }
}

it("random changes to random books keep every rule", { timeout: 10_000 * effort }, () => {
  for (let seed = start + 1; seed <= start + 6000 * effort; seed++) {
    try { check(seed); } catch (e) { (e as Error).message = `Seed ${seed}: ${(e as Error).message}`; throw e; }
  }
  // The examples reach what they are for.
  for (const what of ["changed", "deleted", "created", "mark", "checked", "removed", "revision", "only filled", "only placed", "list", "new cover", "old cover", "same place", "placed", "detail waits", "page waits", "one by one", "the rest later", "on screen", "damaged on screen"])
    expect(counted.get(what) ?? 0, what).toBeGreaterThan(20);
});
