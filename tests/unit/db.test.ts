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

describe("Removing a deleted page for good", () => {
  const mark = { until: 9, index: 1, after: "a", before: "c" };
  const page = (id: string, more: object = {}) => ({ id, bookId: "purged", revision: `${id}1`, text: id, ...more });
  const book = { id: "purged", title: "Title", lang: "de", pageIds: ["a", "b", "c"], lastPage: 1, cover: "a's picture", updated: 1 };
  const seed = async (record: object | null, pages: { id: string }[]) => {
    await DB.del("books", "purged");
    for (const p of await DB.pagesOf<{ id: string }>("purged")) await DB.del("pages", p.id);
    await DB.putBook(record, pages);
  };
  const stored = async () => [(await DB.all<{ id: string }>("books")).find(b => b.id === "purged"), await DB.pagesOf("purged")];
  const deletion = { id: "b", bookId: "purged", mark };
  /** This tab's own deletion, which the device has refused to mark. */
  const own = { ...deletion, own: { base: "b1", checked: false } };

  it("removes the page only, and only with exactly this mark", async () => {
    const short = { ...book, pageIds: ["a", "c"] };
    await seed(short, [page("a"), page("b", { deleted: { ...mark } })]);
    expect(await DB.removePage(deletion)).toBe("gone");
    expect(await stored()).toEqual([short, [page("a")]]);
    expect(await DB.removePage(deletion), "the device has no such page").toBe("gone");
    const others = [{ until: 10 }, { index: 0 }, { after: "x" }, { before: "x" }, { after: undefined }, { before: undefined }].map(change => ({ ...mark, ...change }));
    for (const deleted of [...others, undefined]) {
      const pages = [page("a"), page("b", { deleted })];
      await seed(short, pages);
      expect(await DB.removePage(deletion), JSON.stringify(deleted)).toBe("kept");
      expect(await stored()).toEqual([short, pages]);
    }
    await DB.put("pages", { ...page("b"), bookId: "another", deleted: mark });
    expect(await DB.removePage(deletion)).toBe("kept");
    expect(await DB.page("b")).toMatchObject({ bookId: "another" });
    await DB.del("pages", "b");
  });
  it("removes a page the device could not mark together with its place in the list, and changes nothing else in the book", async () => {
    await seed(book, [page("a"), page("b"), page("c")]);
    expect(await DB.removePage(own)).toBe("gone");
    expect(await stored()).toEqual([{ ...book, pageIds: ["a", "c"] }, [page("a"), page("c")]]);
    await seed({ ...book, pageIds: ["b", "a", "c"], lastPage: 2 }, [page("a"), page("b", { revision: undefined, checked: true }), page("c")]);
    expect(await DB.removePage({ ...deletion, own: { base: "", checked: true } }), "stored before pages had revisions").toBe("gone");
    expect((await stored())[0], "its picture was the cover").toEqual({ ...book, pageIds: ["a", "c"], lastPage: 1, cover: null });
  });
  it("leaves a page alone that another tab has changed, checked, deleted or taken into another book since", async () => {
    for (const more of [{ revision: "b2" }, { checked: true }, { deleted: { ...mark, until: 10 } }, { bookId: "another" }]) {
      const pages = [page("a"), page("b", more)];
      await seed(book, pages);
      expect(await DB.removePage(own), JSON.stringify(more)).toBe("kept");
      expect([(await stored())[0], await DB.page("b")]).toEqual([book, pages[1]]);
    }
    await DB.del("pages", "b");
    await seed(null, [page("a"), page("b")]);
    expect(await DB.removePage(own), "the book was deleted").toBe("kept");
    expect(await stored()).toEqual([undefined, [page("a"), page("b")]]);
  });
  it("never leaves a book without a page: it goes with the save that stores another one", async () => {
    const deleted = page("a", { deleted: mark });
    await seed(book, [deleted, page("b")]);
    expect(await DB.removePage(own)).toBe("alone");
    expect(await stored()).toEqual([book, [deleted, page("b")]]);
    const record = { ...book, pageIds: ["new"] };
    await expect(DB.saveBook(record, [{ page: page("new", { text: () => {} }), base: undefined }], undefined, [own])).rejects.toMatchObject({ name: "DataCloneError" });
    expect(await stored(), "all of it or nothing").toEqual([book, [deleted, page("b")]]);
    await DB.saveBook(record, [{ page: page("new"), base: undefined }], undefined, [own]);
    expect(await stored()).toEqual([{ ...record, lastPage: 0 }, [deleted, page("new")]]);
  });
});

describe("Deleting a book", () => {
  const page = (id: string) => ({ id, bookId: "deleted-book", text: id });
  const stored = async () => [(await DB.all<{ id: string }>("books")).filter(b => b.id === "deleted-book").length, (await DB.pagesOf<{ id: string }>("deleted-book")).map(p => p.id)];

  it("removes the book and its pages together, or nothing", async () => {
    await DB.putBook({ id: "deleted-book" }, [page("p1"), page("p2")]);
    await expect(DB.removeBook("deleted-book", ["p1", {} as string])).rejects.toMatchObject({ name: "DataError" });
    expect(await stored()).toEqual([1, ["p1", "p2"]]);
    await DB.removeBook("deleted-book", ["p1", "p2", "never stored"]);
    expect(await stored()).toEqual([0, []]);
  });
  it("leaves a page alone that this tab never saw", async () => {
    await DB.putBook({ id: "deleted-book" }, [page("p1"), page("unseen")]);
    await DB.removeBook("deleted-book", ["p1"]);
    expect(await stored()).toEqual([0, ["unseen"]]);
    await DB.del("pages", "unseen");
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
