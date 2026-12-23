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

describe("Going on in a book that another tab may have changed", () => {
  const record = (id: string, revision: string | undefined, text: string) => ({ id, bookId: "shared", revision, text });
  const stored = async () => ({
    book: (await DB.all<{ id: string }>("books")).find(b => b.id === "shared"),
    texts: Object.fromEntries((await DB.pagesOf<{ id: string; text: string }>("shared")).map(p => [p.id, p.text])),
  });
  const seed = async () => {
    for (const p of await DB.pagesOf<{ id: string }>("shared")) await DB.del("pages", p.id);
    await DB.putBook({ id: "shared", title: "Newer title", pageIds: ["b", "a", "old"], lastPage: 0 }, [record("a", "a1", "a"), record("b", "b1", "b"), record("old", undefined, "old")]);
  };

  it("Stores pages it knows the latest revision of, and the position in the stored page order", async () => {
    await seed();
    const newer = await DB.resumeBook("shared", null, { pageId: "a", updated: 7 }, [
      { record: record("a", "a2", "a checked"), known: "a1" }, { record: record("old", "old1", "old checked"), known: "" },
    ]);
    expect(newer.size).toBe(0);
    expect(await stored()).toEqual({
      book: { id: "shared", title: "Newer title", pageIds: ["b", "a", "old"], lastPage: 1, updated: 7 },
      texts: { a: "a checked", b: "b", old: "old checked" },
    });
  });
  it("Leaves a page changed or deleted since alone, and returns what is stored instead", async () => {
    await seed();
    await DB.del("pages", "old");
    await DB.put("books", { id: "shared", title: "Newer title", pageIds: ["b", "old"], lastPage: 1 });
    const newer = await DB.resumeBook("shared", null, { pageId: "a", updated: 7 }, [
      { record: record("b", "b2", "stale"), known: "b0" }, { record: record("a", "a2", "no page of the book"), known: "a1" },
      { record: record("old", "old1", "deleted"), known: "" },
    ]);
    expect([...newer]).toEqual([["b", record("b", "b1", "b")], ["a", null], ["old", null]]);
    expect(await stored()).toEqual({
      book: { id: "shared", title: "Newer title", pageIds: ["b", "old"], lastPage: 1, updated: 7 },
      texts: { a: "a", b: "b" },
    });
  });
  it("Does not bring a deleted book back, but stores a book and a page that never were stored", async () => {
    await seed();
    await DB.del("books", "shared");
    expect([...await DB.resumeBook("shared", null, { pageId: "a", updated: 7 }, [{ record: record("a", "a2", "a checked"), known: "a1" }])]).toEqual([["a", null]]);
    expect((await stored()).book).toBeUndefined();
    const held = { id: "shared", title: "Held", pageIds: ["a", "new"], lastPage: 0 };
    expect((await DB.resumeBook("shared", held, { pageId: "new", updated: 8 }, [{ record: record("new", "n1", "new"), known: undefined }])).size).toBe(0);
    expect((await stored()).book).toEqual({ ...held, lastPage: 1, updated: 8 });
    expect((await stored()).texts.new).toBe("new");
  });
});
