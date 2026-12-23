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
  it("never creates a book, and keeps the position when its page is gone", async () => {
    await seed(null, [page("a")]);
    expect(await DB.keepPlace("shared", { pageId: "a", updated: 7 }, { id: "a", revision: "a1" })).toBeNull();
    expect(await stored()).toEqual([undefined, [page("a")]]);
    await seed({ ...book, lastPage: 1 }, [page("a")]);
    await DB.keepPlace("shared", { pageId: "gone", updated: 7 });
    expect((await stored())[0]).toEqual({ ...book, lastPage: 1, updated: 7 });
  });
  it("puts a page the list has lost back into it, but not a deleted one", async () => {
    await seed({ ...book, pageIds: ["b"] }, [page("a"), page("b"), page("c", { deleted: { until: 9, index: 0 } })]);
    await DB.keepPlace("shared", { pageId: "c", updated: 6 });
    expect((await stored())[0]).toEqual({ ...book, pageIds: ["b"], updated: 6 });
    await DB.keepPlace("shared", { pageId: "a", updated: 7 });
    expect((await stored())[0]).toEqual({ ...book, lastPage: 1, updated: 7 });
  });
});

it("Does not replace a page that was checked since its recognition began", async () => {
  await DB.put("pages", { id: "checked-page", bookId: "checked-book", text: "Checked", revision: "r1", checked: true });
  const page = { id: "checked-page", bookId: "checked-book", text: "New result", revision: "r2" };
  expect(await DB.replacePage(page, "r1")).toBe(false);
  expect(await DB.replacePage(page, "r1", true)).toBe(true);
  expect(await DB.page("checked-page")).toEqual(page);
});
