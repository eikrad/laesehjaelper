import { describe, expect, it } from "vitest";
import { type Action, action, type Applied, type BookRow, compose, type Options, type PageChange, project, type Row, type Stored } from "../../src/bookchange";
import type { DeletedMark } from "../../src/page-undo";

const picture = (name: string) => new Blob([name]);
const MARK: DeletedMark = { until: 10, index: 0 }, OTHER_MARK: DeletedMark = { until: 20, index: 1 };

/** A stored book "b" with these pages, all recognised by "r1" unless told otherwise. */
function stored(pages: Record<string, Partial<Row>>, book: Partial<BookRow> = {}): Stored {
  const rows = new Map(Object.entries(pages).map(([id, r]) => [id, { id, bookId: "b", status: "done", recognition: "r1", text: `stored ${id}`, inputBlob: null, ...r } as Row]));
  return { book: { id: "b", title: "Title", revision: "v1", pageIds: [...rows.values()].filter(r => !r.deleted).map(r => r.id), lastPage: 0, cover: "old cover", ...book }, rows };
}
const options = (more: Partial<Options> = {}): Options => ({ bookId: "b", known: "v1", next: "v2", isNew: id => id.startsWith("N"), ...more });
const text = (value: string, more: Partial<PageChange> = {}, data: object = {}): PageChange => ({ data: { status: "done", recognition: "r1", text: value, ...data }, ...more });
const page = (id: string, change: PageChange) => action({ pages: new Map([[id, change]]) });
const added = (id: string, list: string[], more: Partial<Action> = {}) =>
  action({ list, pages: new Map([[id, text("", { pictures: { inputBlob: picture(id) } }, { status: "wait" })]]), covers: new Map([[id, `cover ${id}`]]), ...more });
const title = (value: string) => action({ details: new Map([["title", { value }]]) });
const marks = (id: string, from: DeletedMark | null, to: DeletedMark | "gone" | null, list: string[] = []) => action({ marks: new Map([[id, { from, to }]]), ...(list.length ? { list } : {}) });

function apply(s: Stored, a: Action, more: Partial<Options> = {}): Applied {
  const r = project(s, a, options(more));
  if (r.outcome !== "stored") throw new Error(`Refused: ${r.outcome}`);
  return r;
}
const after = (s: Stored, r: Applied): Stored => ({ book: r.book ?? s.book, rows: r.rows });

describe("which version a change may be made to", () => {
  const book = stored({ P: {} }), none: Stored = { rows: new Map() }, older = stored({ P: {} }, { revision: undefined });
  it.each<[string, Stored, string | undefined, Action, string]>([
    ["the same revision", book, "v1", title("New"), "stored"],
    ["an older book without a revision", older, "", title("New"), "stored"],
    ["another revision", book, "v0", title("New"), "changed"],
    ["a book this tab thinks is new", book, undefined, title("New"), "changed"],
    ["an older book that has a revision now", book, "", title("New"), "changed"],
    ["a book that is gone", none, "v1", title("New"), "deleted"],
    ["a book that is gone, with a whole new list", none, "v1", added("N", ["N"]), "deleted"],
    ["a new book", none, undefined, added("N", ["N"]), "stored"],
  ])("%s", (_name, s, known, a, outcome) => { expect(project(s, a, options({ known })).outcome).toBe(outcome); });

  it("a new book is created only with a page: its title waits until then", () => {
    const r = apply(none, title("New"), { known: undefined });
    expect([r.book, r.put, r.left.details.get("title")?.value]).toEqual([undefined, [], "New"]);
  });
  it("what is no content does not bring a book back", () => {
    const r = apply(none, page("P", text("late", { result: true })), { place: { pageId: "P", id: "m", always: true } });
    expect([r.book, r.put, r.placed, r.left.pages.size]).toEqual([undefined, [], "no", 0]);
  });
});

describe("a recognition result", () => {
  const result = (value: string, recognition = "r1", clean = "background") => text(value, { result: true, pictures: { cleanBlob: picture(clean) } }, { recognition, question: "from this tab" });

  it("fills a page that waits for it, and changes neither the book's revision nor anything else of the page", () => {
    const s = stored({ P: { status: "wait", text: "", deleted: MARK, question: "stored" }, Q: {} });
    const r = apply(s, page("P", result("recognised")), { known: "v0" });
    expect(r.put).toMatchObject([{ id: "P", status: "done", text: "recognised", deleted: MARK, question: "stored" }]);
    expect(r.put[0].cleanBlob).toBeInstanceOf(Blob);
    expect([r.revision, r.book]).toEqual([undefined, undefined]);
  });
  it.each<[string, Partial<Row> | undefined]>([
    ["finished meanwhile", {}], ["waiting for another recognition", { status: "wait", recognition: "r2" }], ["in another book", { status: "wait", bookId: "other" }], ["gone", undefined],
  ])("is dropped for a page that is %s", (_name, row) => {
    const r = apply(stored({ ...(row ? { P: row } : {}), Q: {} }), page("P", result("late")));
    expect([r.put, r.left.pages.size]).toEqual([[], 0]);
  });
  it("that comes too late learns the finished page, but not one of a version this tab has not loaded", () => {
    const s = stored({ P: { text: "the other tab's result" }, Q: {} });
    expect(apply(s, page("P", result("late"))).newer).toEqual([s.rows.get("P")]);
    expect(apply(s, page("P", result("late")), { known: "v0" }).newer).toEqual([]);
    expect(apply(stored({ P: { recognition: "r2" } }), page("P", result("late"))).newer, "recognised again since").toEqual([]);
  });
  it("beside a change that makes no difference gives no new revision", () => {
    const s = stored({ P: { status: "wait", text: "" }, Q: {} });
    for (const a of [title("Title"), page("Q", text("stored Q")), action({ list: ["P", "Q"] })]) {
      const r = apply(s, compose(page("P", result("recognised")), a));
      expect([r.put.map(p => p.text), r.revision]).toEqual([["recognised"], undefined]);
    }
  });
  it("beside a page that has to wait gives no new revision", () => {
    const r = apply(stored({ P: { status: "wait", text: "" } }), compose(added("N", ["P", "N"]), page("P", result("recognised"))), { unready: new Set(["N"]) });
    expect([r.put.map(p => p.id), r.revision, [...r.left.pages.keys()]]).toEqual([["P"], undefined, ["N"]]);
  });
  it("in the same change as an edit of its page: only the edit's own difference counts", () => {
    const s = stored({ P: { status: "wait", text: "" } }), fill = page("P", result("recognised"));
    const same = page("P", text("recognised", {})), corrected = page("P", text("corrected"));
    expect(apply(s, compose(fill, same))).toMatchObject({ put: [{ text: "recognised" }], revision: undefined });
    expect(apply(s, compose(fill, corrected))).toMatchObject({ put: [{ text: "corrected" }], revision: "v2" });
  });
  it("does not replace a newer correction or a newer recognition that waits as well", () => {
    const correction = page("P", text("corrected")), restart = page("P", text("", {}, { status: "wait", recognition: "r2" }));
    expect(compose(correction, page("P", result("late"))).pages.get("P")?.data.text).toBe("corrected");
    expect(compose(restart, page("P", result("late"))).pages.get("P")?.data).toMatchObject({ status: "wait", recognition: "r2" });
    expect(compose(restart, page("P", result("mine", "r2"))).pages.get("P")).toMatchObject({ data: { status: "done", text: "mine" }, result: false });
  });
});

describe("an adult's change to a page", () => {
  it("keeps the stored pictures it does not name, the deletion mark, and the check of the same recognition", () => {
    const photo = picture("photo"), s = stored({ P: { photoBlob: photo, inputBlob: picture("old crop"), checked: true, deleted: MARK }, Q: {} });
    const crop = picture("new crop"), r = apply(s, page("P", text("corrected", { pictures: { inputBlob: crop } })));
    expect(r.put).toEqual([expect.objectContaining({ text: "corrected", checked: true, deleted: MARK })]);
    expect([r.put[0].photoBlob, r.put[0].inputBlob]).toEqual([photo, crop]);
    expect(r.revision).toBe("v2");
  });
  it("takes the check back when the page is recognised again, and cannot set one by itself", () => {
    const restart = apply(stored({ P: { checked: true } }), page("P", text("", {}, { status: "wait", recognition: "r2" })));
    expect(restart.put[0]).not.toHaveProperty("checked");
    const edited = apply(stored({ P: {} }), page("P", text("corrected", {}, { checked: true })));
    expect(edited.put[0]).not.toHaveProperty("checked");
    expect(apply(stored({ P: {} }), page("P", text("stored P", { check: true }))).put[0].checked).toBe(true);
  });
  it("made while the page waited keeps the result another tab has stored for the same recognition", () => {
    const background = picture("background"), s = stored({ P: { text: "recognised", cleanBlob: background } });
    const r = apply(s, page("P", text("", { check: true, pictures: { cleanBlob: null } }, { status: "wait", question: "Why?" })));
    expect(r.put).toEqual([{ ...s.rows.get("P")!, question: "Why?" }]);
    expect(r.put[0].cleanBlob).toBe(background);
    expect(apply(s, page("P", text("", {}, { status: "wait" }))).revision).toBeUndefined();
  });
  it("never creates a page the device had before, nor one without its place in the list", () => {
    const s = stored({ Q: {} });
    expect(project(s, page("P", text("corrected")), options())).toEqual({ outcome: "changed" });
    expect(project(s, action({ list: ["P", "Q"], pages: new Map([["P", text("corrected")]]) }), options())).toEqual({ outcome: "changed" });
    expect(project(s, page("N", text("new")), options())).toEqual({ outcome: "changed" });
  });
  it("never touches a page of another book", () => {
    expect(project(stored({ P: { bookId: "other" }, Q: {} }), page("P", text("corrected")), options())).toEqual({ outcome: "changed" });
  });
  it("that makes no difference writes nothing, also on a page from an older version of the app", () => {
    const s = stored({ P: { revision: "page revision", question: undefined, paras: null, manualEdits: undefined } }, { revision: undefined, cover: undefined });
    const a = compose(page("P", text("stored P", { check: false }, { question: "", paras: undefined, phraseCues: undefined })), title("Title"));
    expect(apply(s, a, { known: "" })).toMatchObject({ put: [], book: undefined, revision: undefined });
    const r = apply(s, page("P", text("stored P", {}, { manualEdits: false })), { known: "" });
    expect([r.revision, "revision" in r.put[0]], "false says more than nothing; the page's own revision goes").toEqual(["v2", false]);
  });
});

describe("deleting and Undo", () => {
  const live = stored({ P: {}, Q: {} }), deleted = stored({ P: { deleted: MARK }, Q: {} });

  it("puts the mark on, takes it off and removes the page, each only from exactly the mark expected", () => {
    expect(apply(live, marks("P", null, MARK, ["Q"])).rows.get("P")?.deleted).toEqual(MARK);
    expect(apply(deleted, marks("P", MARK, null, ["P", "Q"])).rows.get("P")).not.toHaveProperty("deleted");
    expect(apply(deleted, marks("P", MARK, "gone", ["Q"]))).toMatchObject({ remove: ["P"], put: [] });
    for (const [s, from, to] of [[live, MARK, null], [live, MARK, "gone"], [deleted, null, OTHER_MARK], [deleted, OTHER_MARK, null], [deleted, OTHER_MARK, "gone"]] as const)
      expect(project(s, marks("P", from, to), options())).toEqual({ outcome: "changed" });
  });
  it("of a new page whose photo is not ready wait with it, and nothing is refused", () => {
    const s = stored({ P: {} }), r = apply(s, compose(added("N", ["P", "N"]), compose(title("New"), marks("N", null, MARK, ["P"]))), { unready: new Set(["N"]) });
    expect([r.book?.title, r.book?.pageIds, [...r.left.pages.keys()], [...r.left.marks.keys()]]).toEqual(["New", ["P"], ["N"], ["N"]]);
    expect(apply(after(s, r), r.left, { known: "v2", next: "v3" }).rows.get("N")?.deleted).toEqual(MARK);
  });
  it("on a page that is gone: removing it is done, Undo is refused", () => {
    const s = stored({ Q: {} });
    expect(apply(s, marks("P", MARK, "gone"))).toMatchObject({ remove: [], put: [], revision: undefined });
    expect(project(s, marks("P", MARK, null), options())).toEqual({ outcome: "changed" });
  });
  it("that were both not stored yet cancel out, and the result that failed with them stays", () => {
    const failed = compose(page("P", text("recognised", { result: true })), marks("P", MARK, null, ["P", "Q"]));
    const r = apply(stored({ P: { status: "wait", text: "", deleted: MARK }, Q: {} }), failed);
    expect(r.rows.get("P")).toMatchObject({ status: "done", text: "recognised" });
    expect(r.rows.get("P")?.deleted).toBeUndefined();
    expect(compose(marks("P", null, MARK, ["Q"]), marks("P", { ...MARK }, null, ["P", "Q"])).marks.size).toBe(0);
    expect(compose(marks("P", null, MARK, ["Q"]), marks("P", MARK, "gone")).marks.get("P")).toEqual({ from: null, to: "gone" });
  });
  it("a page removed for good is not created again by its other waiting changes, but the language chosen on it stays", () => {
    const recrop = action({ pages: new Map([["P", text("", { pictures: { inputBlob: picture("new") } }, { status: "wait", recognition: "r2" })]]), details: new Map([["lang", { value: "de", page: "P" }]]) });
    const r = apply(live, compose(recrop, marks("P", null, "gone", ["Q"])), { unready: new Set(["P"]) });
    expect([[...r.rows.keys()], r.book?.lang, r.left.pages.size]).toEqual([["Q"], "de", 0]);
  });
});

describe("the list, the cover and the place", () => {
  it("the list names exactly the pages there are: the wanted order first, then those it leaves out", () => {
    const s = stored({ P: {}, Q: {}, R: {}, S: { deleted: MARK } }, { pageIds: ["X", "P", "Q"] });
    expect(apply(s, action({ list: ["S", "Q", "X", "Q", "P"] })).book?.pageIds).toEqual(["Q", "P", "R"]);
  });
  it("there is always a page: deleting the only stored one waits for the one that is to take over", () => {
    const s = stored({ P: { text: "old" } }), a = [added("N", ["N", "P"]), page("P", text("corrected")), title("New"), marks("P", null, MARK, ["N"])].reduce(compose);
    const r = apply(s, a, { unready: new Set(["N"]) });
    expect(r.book).toMatchObject({ title: "New", pageIds: ["P"], cover: "old cover", lastPage: 0 });
    expect([r.rows.get("P")?.text, r.rows.get("P")?.deleted]).toEqual(["corrected", undefined]);
    expect([[...r.left.pages.keys()], r.left.marks.get("P"), r.left.list]).toEqual([["N"], { from: null, to: MARK }, ["N"]]);
    const later = apply(after(s, r), r.left, { known: "v2", next: "v3" });
    expect(later.book).toMatchObject({ pageIds: ["N"], cover: "cover N" });
    expect(later.rows.get("P")?.deleted).toEqual(MARK);
  });
  it("a page to be removed for good keeps its waiting text as long as its removal waits", () => {
    const a = [added("N", ["N", "P"]), page("P", text("corrected")), marks("P", null, "gone", ["N"])].reduce(compose);
    const r = apply(stored({ P: {} }), a, { unready: new Set(["N"]) });
    expect([r.rows.get("P")?.text, r.revision, r.left.pages.get("P")?.data.text]).toEqual(["stored P", undefined, "corrected"]);
  });
  it("nothing of a new book is stored while its only page waits", () => {
    const a = compose(added("N", ["N"]), title("New"));
    const r = apply({ rows: new Map() }, a, { known: undefined, unready: new Set(["N"]) });
    expect([r.book, r.put, r.left === a]).toEqual([undefined, [], true]);
  });
  it("a new first page whose picture is not ready leaves cover, language, list and revision alone", () => {
    const s = stored({ P: {}, Q: {} }, { lang: "da" });
    const r = apply(s, added("N", ["N", "P", "Q"], { details: new Map([["lang", { value: "de", page: "N" }]]) }), { unready: new Set(["N"]) });
    expect([r.book, r.put, r.revision]).toEqual([undefined, [], undefined]);
    expect(apply(s, r.left).book).toMatchObject({ pageIds: ["N", "P", "Q"], cover: "cover N", lang: "de" });
  });
  it("a first page whose new photo is not ready keeps the old cover until then", () => {
    const s = stored({ P: {}, Q: {} }), a = compose(action({ pages: page("P", text("", {}, { status: "wait" })).pages, covers: new Map([["P", "cover P"]]) }), title("New"));
    const r = apply(s, a, { unready: new Set(["P"]) });
    expect(r.book).toMatchObject({ title: "New", cover: "old cover" });
    expect(apply(after(s, r), r.left, { known: "v2", next: "v3" }).book?.cover).toBe("cover P");
  });
  it("the cover shows the first page: a new picture, the old one while it stays first, or none", () => {
    const s = stored({ P: {}, Q: {} });
    expect(apply(s, action({ list: ["Q", "P"] })).book?.cover).toBeNull();
    expect(apply(s, action({ list: ["Q", "P"], covers: new Map([["Q", "cover Q"], ["P", "cover P"]]) })).book?.cover).toBe("cover Q");
    expect(apply(s, title("New")).book?.cover).toBe("old cover");
    expect(apply(s, marks("P", null, MARK, ["Q"])).book?.cover).toBeNull();
  });
  it("a first page with a new picture but no cover of it shows none, never the earlier one", () => {
    const s = stored({ P: {}, Q: {} }), photo = (more: Partial<Action>) => apply(s, action({ pages: page("P", text("", {}, { status: "wait" })).pages, ...more })).book?.cover;
    expect(photo({ covers: new Map([["P", null]]) })).toBeNull();
    expect(photo({ details: new Map([["title", { value: "New" }]]) })).toBe("old cover");
    expect(apply(s, compose(action({ covers: new Map([["P", null]]) }), action({ covers: new Map([["P", "cover P"]]) }))).book?.cover).toBe("cover P");
  });
  it("the place stays with its page, else with its number", () => {
    const s = stored({ P: {}, Q: {}, R: {} }, { lastPage: 1 });
    expect(apply(s, action({ list: ["Q", "R", "P"] })).book?.lastPage).toBe(0);
    expect(apply(s, marks("Q", null, MARK, ["P", "R"])).book?.lastPage).toBe(1);
    expect(apply(stored({ P: {}, Q: {} }, { lastPage: 1 }), marks("Q", null, MARK, ["P"])).book?.lastPage).toBe(0);
  });
  it("an old book without a revision or a list opens on the same page after a move", () => {
    const s = stored({ P: {}, Q: {}, R: {} }, { revision: undefined, pageIds: undefined, lastPage: 1 }), openedIds = ["P", "Q", "R"];
    const r = apply(s, action({ list: ["Q", "P", "R"] }), { known: "", openedIds });
    expect(r.book).toMatchObject({ pageIds: ["Q", "P", "R"], lastPage: 0, revision: "v2" });
    expect(apply(s, action({ list: openedIds }), { known: "", openedIds }).book, "no difference").toBeUndefined();
  });
  it("a choice of page counts now, or later while nobody has chosen since; it is no change to the content", () => {
    const s = stored({ P: {}, Q: {}, R: { deleted: MARK } }, { placeMark: "m1", updated: 50 }), choice = { pageId: "Q", id: "m2" };
    const now = apply(s, action({}), { known: "v0", place: { ...choice, always: true }, updated: 7 });
    expect(now).toMatchObject({ placed: "yes", revision: undefined, put: [], book: { lastPage: 1, placeMark: "m2", revision: "v1", updated: 50 } });
    expect(apply(s, action({}), { place: { ...choice, seen: "m1" }, updated: 70 })).toMatchObject({ placed: "yes", book: { updated: 70 } });
    expect(apply(s, action({}), { place: { ...choice, seen: null } })).toMatchObject({ placed: "late", book: undefined });
    expect(apply(s, action({}), { place: { pageId: "R", id: "m2", always: true } })).toMatchObject({ placed: "no", book: undefined });
  });
  it("a page the list has lost comes back at its end when it is chosen", () => {
    const s = stored({ P: {}, Q: {} }, { pageIds: ["P"] });
    expect(apply(s, action({}), { place: { pageId: "Q", id: "m", always: true } }).book).toMatchObject({ pageIds: ["P", "Q"], lastPage: 1 });
  });
});

describe("the book's language", () => {
  const read = (id: string, lang: string, more: Partial<PageChange> = {}) =>
    action({ pages: new Map([[id, text("", more, { status: "wait", recognition: `${id} ${lang}`, lang })]]), details: new Map([["lang", { value: lang, page: id }]]) });
  const s = stored({ P: { lang: "da" }, Q: { lang: "da" } }, { lang: "da" });
  const langs = (r: Applied) => [r.book?.lang, r.rows.get("P")?.lang, r.rows.get("Q")?.lang];

  it("is the one chosen last, in whatever order the pages were changed first", () => {
    expect(langs(apply(s, [read("P", "de"), read("Q", "en"), read("P", "da")].reduce(compose)))).toEqual(["da", "da", "en"]);
    expect(langs(apply(s, [read("P", "de"), read("Q", "en")].reduce(compose)))).toEqual(["en", "de", "en"]);
    expect(langs(apply(s, [read("Q", "en"), read("P", "de")].reduce(compose)))).toEqual(["de", "de", "en"]);
  });
  it("is not set back when an earlier choice's page is stored late", () => {
    const first = apply(s, read("P", "de"), { unready: new Set(["P"]) });
    expect(langs(first), "waits with its page").toEqual([undefined, "da", "da"]);
    for (const newer of [read("Q", "en"), action({ details: new Map([["lang", { value: "en" }]]) })]) {
      const second = apply(s, compose(first.left, newer), { unready: new Set(["P"]) }), now = after(s, second);
      expect(second.book?.lang).toBe("en");
      const repaired = apply(now, second.left, { known: "v2", next: "v3" });
      expect([(repaired.book ?? now.book)?.lang, repaired.rows.get("P")?.lang]).toEqual(["en", "de"]);
    }
  });
});
