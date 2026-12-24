import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { DB } from "../../src/db";

describe("DB", () => {
  it("Stores, reads and deletes books and pages", async () => {
    await DB.put("books", { id: "b1", title: "Bog" });
    await DB.put("pages", { id: "p1", bookId: "b1", text: "a" });
    await DB.put("pages", { id: "p2", bookId: "b1", text: "b" });
    await DB.put("pages", { id: "p3", bookId: "b2", text: "c" });
    expect((await DB.all<{ id: string }>("books")).map((b) => b.id)).toEqual(["b1"]);
    expect((await DB.pagesOf<{ id: string }>("b1")).map((p) => p.id).sort()).toEqual(["p1", "p2"]);
    await DB.del("pages", "p1");
    expect((await DB.pagesOf<{ id: string }>("b1")).map((p) => p.id)).toEqual(["p2"]);
  });
});

it("Saves an imported book completely or not at all", async () => {
  const book = { id: "atomic-import", title: "Testimport" };
  await expect(DB.putBook(book, [
    { id: "import-first", bookId: book.id, text: "Første side" },
    { id: {}, bookId: book.id, text: "Ungültiger IndexedDB-Schlüssel" },
  ])).rejects.toMatchObject({ name: "DataError" });
  expect(await DB.pagesOf(book.id)).toEqual([]);
  expect((await DB.all<{ id: string }>("books")).some(b => b.id === book.id)).toBe(false);

  await DB.putBook(book, [{ id: "import-first", bookId: book.id, text: "Første side" }]);
  expect(await DB.pagesOf(book.id)).toEqual([{ id: "import-first", bookId: book.id, text: "Første side" }]);
  expect((await DB.all<{ id: string }>("books")).some(b => b.id === book.id)).toBe(true);
});

it("Replaces recognition results only if the stored page still has the expected revision", async () => {
  await DB.put("pages", { id: "revision-page", bookId: "revision-book", text: "Earlier result" });
  expect(await DB.replacePage({ id: "revision-page", text: "New result", revision: "new" }, undefined)).toBe(true);
  await DB.put("pages", { id: "revision-page", text: "Newer manual edit", revision: "edited" });
  expect(await DB.replacePage({ id: "revision-page", text: "Stale result", revision: "stale" }, "new")).toBe(false);
  expect((await DB.all<{ id: string; text: string }>("pages")).find(p => p.id === "revision-page")?.text).toBe("Newer manual edit");
  await DB.del("pages", "revision-page");
  expect(await DB.replacePage({ id: "revision-page", text: "Do not restore", revision: "restored" }, "edited")).toBe(false);
  expect((await DB.all<{ id: string }>("pages")).some(p => p.id === "revision-page")).toBe(false);
});

describe("Saving where a book was left and which page was checked", () => {
  const page = (id: string, more: object = {}) => ({ id, bookId: "shared", revision: `${id}1`, text: id, ...more });
  const book = { id: "shared", title: "Title", pageIds: ["b", "a"], lastPage: 0 };
  const seed = async (record: object | null, pages: { id: string }[]) => {
    await DB.del("books", "shared");
    for (const p of await DB.pagesOf<{ id: string }>("shared")) await DB.del("pages", p.id);
    await DB.putBook(record, pages);
  };
  const stored = async () => [(await DB.all<{ id: string }>("books")).find(b => b.id === "shared"), await DB.pagesOf("shared")];

  it("changes only the check and the position, found by the page's ID in the stored order", async () => {
    await seed(book, [page("a"), page("b")]);
    expect(await DB.keepPlace("shared", { pageId: "a", updated: 7 }, { id: "b", revision: "b1" })).toBeUndefined();
    expect(await stored()).toEqual([{ ...book, lastPage: 1, updated: 7 }, [page("a"), page("b", { checked: true })]]);
  });
  it("accepts a second check of the same text, and a page stored before pages had revisions", async () => {
    await seed(book, [page("a", { checked: true }), page("b", { revision: undefined })]);
    expect(await DB.keepPlace("shared", { pageId: "a", updated: 7 }, { id: "a", revision: "a1" })).toBeUndefined();
    expect(await DB.keepPlace("shared", { pageId: "a", updated: 7 }, { id: "b", revision: "" })).toBeUndefined();
    expect((await stored())[1]).toEqual([page("a", { checked: true }), page("b", { revision: undefined, checked: true })]);
  });
  it("leaves a changed page alone and returns it; returns null for a deleted one", async () => {
    const pages = [page("a", { revision: "a2" }), page("b", { deleted: { until: 9, index: 0 } }), page("other", { bookId: "another" })];
    await seed(book, pages);
    const check = (id: string) => DB.keepPlace("shared", { pageId: "a", updated: 7 }, { id, revision: `${id}1` });
    expect(await check("a")).toEqual(pages[0]);
    for (const id of ["b", "gone", "other"]) expect(await check(id), id).toBeNull();
    expect((await stored())[1]).toEqual(pages.slice(0, 2));
    await DB.del("pages", "other");
  });
  it("never creates a book", async () => {
    await seed(null, [page("a")]);
    expect(await DB.keepPlace("shared", { pageId: "a", updated: 7 }, { id: "a", revision: "a1" })).toBeNull();
    expect(await stored()).toEqual([undefined, [page("a")]]);
  });
  it("a place on a missing, deleted or foreign page changes nothing, but a check beside it is stored", async () => {
    const old = { ...book, pageIds: undefined, lastPage: 1 };
    const pages = [page("a"), page("b", { deleted: { until: 9, index: 0 } }), page("other", { bookId: "another" })];
    for (const pageId of ["gone", "b", "other"]) {
      await seed(old, pages);
      const at = { pageId, updated: 7, pageIds: ["a", pageId] };
      expect(await DB.keepPlace("shared", at, { id: "a", revision: "a1" })).toBeUndefined();
      expect(await stored(), pageId).toEqual([old, [page("a", { checked: true }), pages[1]]]);
      await DB.saveBook(null, [{ page: page("a", { text: "Edited" }), base: "a1" }], { bookId: "shared", ...at });
      expect((await stored())[0], pageId).toEqual(old);
    }
    await DB.del("pages", "other");
  });
  it("puts a page the list has lost back into it", async () => {
    await seed({ ...book, pageIds: ["b"] }, [page("a"), page("b")]);
    await DB.keepPlace("shared", { pageId: "a", updated: 7 });
    expect((await stored())[0]).toEqual({ ...book, lastPage: 1, updated: 7 });
  });
  it("gives a book without a page list the one shown, and changes nothing else in it", async () => {
    const place = { pageId: "b", updated: 7, pageIds: ["a", "b"] };
    await seed({ ...book, title: "New title", pageIds: undefined }, [page("a"), page("b")]);
    await DB.keepPlace("shared", place);
    expect((await stored())[0]).toEqual({ ...book, title: "New title", pageIds: ["a", "b"], lastPage: 1, updated: 7 });
    await seed({ ...book, pageIds: [] }, [page("a"), page("b")]);
    await DB.keepPlace("shared", place);
    expect((await stored())[0], "an empty list is no better than none").toEqual({ ...book, pageIds: ["a", "b"], lastPage: 1, updated: 7 });
    await seed(book, [page("a"), page("b")]);
    await DB.keepPlace("shared", place);
    expect((await stored())[0], "a stored list stays as it is").toEqual({ ...book, updated: 7 });
  });
});

describe("Where a book is open when its record is saved", () => {
  const page = (id: string, more: object = {}) => ({ id, bookId: "placed", revision: `${id}1`, text: id, ...more });
  const book = { id: "placed", title: "Title", pageIds: ["a", "b", "c"], lastPage: 1, updated: 1 };
  const seed = async (record: object | null, pages: { id: string }[] = [page("a"), page("b"), page("c")]) => {
    await DB.del("books", "placed");
    for (const p of await DB.pagesOf<{ id: string }>("placed")) await DB.del("pages", p.id);
    await DB.putBook(record, pages);
  };
  const stored = async () => (await DB.all<typeof book>("books")).find(b => b.id === "placed");

  it("a new order keeps the page the book was left on, whatever number the record names", async () => {
    await seed(book);
    await DB.saveBook({ ...book, title: "New", pageIds: ["b", "c", "a"], lastPage: 2, updated: 5 }, []);
    expect(await stored()).toEqual({ ...book, title: "New", pageIds: ["b", "c", "a"], lastPage: 0, updated: 5 });
  });
  it("without that page the book stays at the same number, at most its last page", async () => {
    await seed(book);
    await DB.saveBook({ ...book, pageIds: ["a", "c"], lastPage: 0 }, []);
    expect(await stored()).toMatchObject({ pageIds: ["a", "c"], lastPage: 1 });
    await DB.saveBook({ ...book, pageIds: ["a"], lastPage: 0 }, []);
    expect(await stored()).toMatchObject({ pageIds: ["a"], lastPage: 0 });
  });
  it("a book not stored yet starts where its record says", async () => {
    await seed(null, []);
    await DB.saveBook({ ...book, lastPage: 2 }, []);
    expect(await stored()).toMatchObject({ lastPage: 2 });
  });
  it("a place given with the record is stored with it, also on a page stored by the same save", async () => {
    await seed(book);
    const pageIds = ["a", "b", "new", "c"], at = { bookId: "placed", pageId: "new", updated: 5, pageIds };
    await DB.saveBook({ ...book, pageIds, lastPage: 0, updated: 5 }, [{ page: page("new"), base: undefined }], at);
    expect(await stored()).toEqual({ ...book, pageIds, lastPage: 2, updated: 5 });
  });
  it("a place on a page that is deleted by the same save, missing or foreign leaves the book where it was", async () => {
    await seed(book, [page("a"), page("b"), page("c"), page("foreign", { bookId: "another" })]);
    const record = { ...book, pageIds: ["b", "c"], lastPage: 1 };
    const deleted = { page: page("a", { deleted: { until: 9, index: 0 } }), base: "a1" };
    for (const pageId of ["a", "gone", "foreign"]) {
      await DB.saveBook(record, [deleted], { bookId: "placed", pageId, updated: 5 });
      expect(await stored(), pageId).toEqual({ ...record, lastPage: 0 });
    }
    await DB.del("pages", "foreign");
  });
  it("pages saved without the record take a place along and change nothing else in the book", async () => {
    await seed(book);
    await DB.saveBook(null, [{ page: page("a", { text: "Edited" }), base: "a1" }]);
    expect(await stored()).toEqual(book);
    await DB.saveBook(null, [{ page: page("a", { text: "Edited" }), base: "a1" }], { bookId: "placed", pageId: "c", updated: 5 });
    expect(await stored()).toEqual({ ...book, lastPage: 2, updated: 5 });
    await seed(null);
    await DB.saveBook(null, [], { bookId: "placed", pageId: "c", updated: 5 });
    expect(await stored(), "and never create it").toBeUndefined();
  });
});

it("Does not replace a page that was checked since its recognition began", async () => {
  await DB.put("pages", { id: "checked-page", bookId: "checked-book", text: "Checked", revision: "r1", checked: true });
  const page = { id: "checked-page", bookId: "checked-book", text: "New result", revision: "r2" };
  expect(await DB.replacePage(page, "r1")).toBe(false);
  expect(await DB.replacePage(page, "r1", true)).toBe(true);
  expect(await DB.page("checked-page")).toEqual(page);
});

describe("Saving a page that another tab has checked meanwhile", () => {
  const checked = { id: "edited-page", bookId: "edited-book", text: "Recognised", revision: "r1", recognition: "first", checked: true };
  const edit = { id: "edited-page", bookId: "edited-book", text: "Corrected", revision: "r2", recognition: "first" };
  const save = (page: object, base: string | undefined) => DB.saveBook(null, [{ page: page as typeof edit, base }]);

  it("keeps the check when the same text is edited, and returns what is stored", async () => {
    await DB.put("pages", checked);
    expect(await save(edit, "r1")).toEqual([{ page: { ...edit, checked: true } }]);
    expect(await DB.page("edited-page")).toEqual({ ...edit, checked: true });
  });
  it("keeps it on a page stored before pages had revisions", async () => {
    const older = { ...checked, revision: undefined, recognition: undefined };
    await DB.put("pages", older);
    expect(await save({ ...edit, recognition: undefined }, "")).toMatchObject([{ page: { text: "Corrected", checked: true } }]);
  });
  it("does not carry it to another recognition of the page, whether waiting or done", async () => {
    for (const status of ["wait", "done"]) {
      await DB.put("pages", checked);
      const again = { ...edit, recognition: "second", status };
      expect(await save(again, "r1")).toEqual([{ page: again }]);
      expect(await DB.page("edited-page")).toEqual(again);
    }
  });
  it("does not carry it over from a text this tab has not seen", async () => {
    await DB.put("pages", { ...checked, revision: "other" });
    expect(await save(edit, "r1")).toEqual([{ page: edit }]);
    await DB.put("pages", checked);
    expect(await save(edit, undefined)).toEqual([{ page: edit }]);
  });
  it("stores nothing at all when one record cannot be stored", async () => {
    await DB.put("pages", checked);
    await expect(DB.saveBook({ id: "edited-book" }, [{ page: edit, base: "r1" }, { page: { ...edit, id: {} as string }, base: "" }])).rejects.toMatchObject({ name: "DataError" });
    await expect(DB.saveBook({ id: "edited-book" }, [{ page: { ...edit, text: (() => {}) as unknown as string }, base: "r1" }])).rejects.toMatchObject({ name: "DataCloneError" });
    expect(await DB.page("edited-page")).toEqual(checked);
    expect((await DB.all<{ id: string }>("books")).some(b => b.id === "edited-book")).toBe(false);
  });
});

describe("Saving what recognition does to a page", () => {
  const stored = { id: "read-page", bookId: "read-book", text: "Corrected elsewhere", revision: "r2" };
  const result = { id: "read-page", bookId: "read-book", text: "Recognised", revision: "r3" };
  const save = (base: string | undefined, more: { page: typeof result; base: string | undefined }[] = []) =>
    DB.saveBook(null, [{ page: result, base, ifCurrent: true }, ...more]);

  it("replaces only the page it was made from", async () => {
    await DB.put("pages", stored);
    expect(await save("r2")).toEqual([{ page: result }]);
    expect(await DB.page("read-page")).toEqual(result);
    await DB.put("pages", { ...stored, revision: undefined });
    expect(await save("")).toEqual([{ page: result }]);
  });
  it("leaves a newer page alone and returns it, while the other pages are stored", async () => {
    await DB.put("pages", stored);
    const other = { ...result, id: "read-other" };
    expect(await save("r1", [{ page: other, base: undefined }])).toEqual([{ newer: stored }, { page: other }]);
    expect([await DB.page("read-page"), await DB.page("read-other")]).toEqual([stored, other]);
  });
  it("does not bring back a deleted page, whether it is gone or can still be undone", async () => {
    await DB.del("pages", "read-page");
    expect(await save("r2")).toEqual([{ newer: null }]);
    expect(await DB.page("read-page")).toBeUndefined();
    const undoable = { ...stored, deleted: { until: 9, index: 0 } };
    await DB.put("pages", undoable);
    expect(await save("r1")).toEqual([{ newer: null }]);
    expect(await DB.page("read-page")).toEqual(undoable);
  });
  it("stores a page that never reached the device", async () => {
    await DB.del("pages", "read-page");
    expect(await save(undefined)).toEqual([{ page: result }]);
  });
});

describe("Storing only whether a page is deleted", () => {
  const mark = { until: 9, index: 0 };
  const stored = { id: "marked", bookId: "marked-book", text: "Good", revision: "r1", checked: true };
  const save = (page: object, base: string) => DB.saveBook(null, [{ page: { id: "marked", bookId: "marked-book", text: "Without its picture", ...page }, base, markOnly: true }]);

  it("sets or takes back the mark on the page as it is stored, and changes nothing else in it", async () => {
    await DB.put("pages", stored);
    const marked = { ...stored, deleted: mark, revision: "r2" };
    expect(await save({ deleted: mark, revision: "r2" }, "r1")).toEqual([{ page: marked }]);
    expect(await DB.page("marked")).toEqual(marked);
    expect(await save({ deleted: { ...mark }, revision: "r3" }, "r2"), "nothing to change").toEqual([{ page: marked }]);
    await save({ revision: "r4" }, "r2");
    expect(await DB.page("marked")).toEqual({ ...stored, deleted: undefined, revision: "r4" });
  });
  it("leaves a page alone that another tab has changed or removed", async () => {
    await DB.put("pages", stored);
    expect(await save({ deleted: mark, revision: "r2" }, "r0")).toEqual([{ newer: stored }]);
    expect(await DB.page("marked")).toEqual(stored);
    await DB.del("pages", "marked");
    expect(await save({ deleted: mark, revision: "r2" }, "r1")).toEqual([{ newer: null }]);
    expect(await DB.page("marked")).toBeUndefined();
  });
});

describe("Deleting a book", () => {
  const page = (id: string) => ({ id, bookId: "deleted-book", text: id });
  const stored = async () => [(await DB.all<{ id: string }>("books")).filter(b => b.id === "deleted-book").length, (await DB.pagesOf<{ id: string }>("deleted-book")).map(p => p.id)];

  it("removes the book and its pages together, or nothing", async () => {
    await DB.putBook({ id: "deleted-book" }, [page("p1"), page("p2")]);
    await expect(DB.remove(["p1", {} as string], "deleted-book")).rejects.toMatchObject({ name: "DataError" });
    expect(await stored()).toEqual([1, ["p1", "p2"]]);
    await DB.remove(["p1", "p2", "never stored"], "deleted-book");
    expect(await stored()).toEqual([0, []]);
  });
  it("leaves a page alone that this tab never saw", async () => {
    await DB.putBook({ id: "deleted-book" }, [page("p1"), page("unseen")]);
    await DB.remove(["p1"], "deleted-book");
    expect(await stored()).toEqual([0, ["unseen"]]);
    await DB.del("pages", "unseen");
  });
});
