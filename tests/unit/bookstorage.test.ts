import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { action, type Applied, type MarkChange, type Options } from "../../src/bookchange";
import { NotStored, purge, read, removeBook, revision, write } from "../../src/bookstorage";
import { failing } from "./storage-faults";
import { putRecord } from "./stored-record";

const MARK = { until: 10, index: 0 };
let books = 0;
const newId = () => `book ${++books}`;
const edit = (id: string, text: string) => action({ pages: new Map([[id, { data: { status: "done", text } }]]) });
const mark = (id: string, change: MarkChange) => action({ marks: new Map([[id, change]]) });
const options = (bookId: string, known: string | undefined, next: string, more: Partial<Options> = {}): Options => ({ bookId, known, next, isNew: () => false, ...more });
/** A stored book of these pages at revision "r1". Page IDs start with the book's. */
async function book(...names: string[]) {
  const id = newId(), ids = names.map(n => `${id} ${n}`);
  await write(action({ list: ids, pages: new Map(ids.map(p => [p, { data: { status: "done", text: `stored ${p.slice(id.length + 1)}` } }])) }), options(id, undefined, "r1", { isNew: () => true }));
  return { id, ids };
}

it("a change made from an older version of the book changes nothing on the device", async () => {
  const { id, ids: [P] } = await book("P", "Q");
  await write(edit(P, "from the other tab"), options(id, "r1", "r2"));
  const before = await read(id);
  const answer = await write(edit(P, "from this tab"), options(id, "r1", "r3"));
  expect(await read(id)).toEqual(before);
  expect(answer).toEqual({ outcome: "changed" });
});

it("a change reads only the pages it is about; one to the list or a mark needs them all", async () => {
  const { id, ids: [P, Q] } = await book("P", "Q");
  expect([...((await write(edit(P, "corrected"), options(id, "r1", "r2"))) as Applied).rows.keys()]).toEqual([P]);
  expect([...((await write(mark(P, { from: null, to: MARK }), options(id, "r2", "r3"))) as Applied).rows.keys()]).toEqual([P, Q]);
  expect((await read(id)).book?.pageIds).toEqual([Q]);
  const placed = await write(action({}), options(id, "r3", "", { place: { pageId: Q, id: "m", always: true } }));
  expect(placed).toMatchObject({ placed: "yes", seen: null });
  expect(await write(action({}), options(id, "r3", "", { place: { pageId: Q, id: "n", always: true } }))).toMatchObject({ seen: "m" });
});

it("a page of another book is not written, also when the list changes", async () => {
  const one = await book("P"), other = await book("P"), before = await read(other.id);
  const a = action({ list: [other.ids[0], one.ids[0]], pages: edit(other.ids[0], "taken over").pages });
  expect(await write(a, options(one.id, "r1", "r2", { isNew: () => true }))).toEqual({ outcome: "changed" });
  expect(await read(other.id)).toEqual(before);
});

it.each(["no new data", "no writes", "late abort"] as const)("%s: everything of a change stays as it was, and the error tells which place was seen", async fault => {
  const { id, ids: [P, Q] } = await book("P", "Q");
  await write(action({}), options(id, "r1", "", { place: { pageId: Q, id: "m", always: true } }));
  const before = await read(id), a = action({ ...edit(P, "corrected"), list: [Q, P], details: new Map([["title", { value: "New" }]]) });
  const error = await failing(fault, () => write(a, options(id, "r1", "r2"))).catch(e => e);
  expect(error).toBeInstanceOf(NotStored);
  expect(error.seen).toBe("m");
  expect(await read(id)).toEqual(before);
});

it("a device that cannot be reached: no place was seen", async () => {
  const { id, ids: [P] } = await book("P");
  const error = await failing("unreachable", () => write(edit(P, "corrected"), options(id, "r1", "r2"))).catch(e => e);
  expect(error).toBeInstanceOf(NotStored);
  expect(error.seen).toBeUndefined();
});

it("removing a deleted page takes exactly the mark it was deleted with, and gives no new revision", async () => {
  const { id, ids: [P] } = await book("P", "Q"), other = newId();
  await write(mark(P, { from: null, to: MARK }), options(id, "r1", "r2"));
  expect(await purge(id, P, { ...MARK, until: 11 })).toBe(false);
  expect(await purge(other, P, MARK)).toBe(false);
  expect((await read(id)).rows.has(P)).toBe(true);
  expect(await purge(id, P, { ...MARK })).toBe(true);
  expect([(await read(id)).rows.has(P), await revision(id)]).toEqual([false, "r2"]);
  expect(await purge(id, P, MARK), "gone already").toBe(true);
});

it("deleting a book takes all its pages along, also deleted ones and those its list has lost", async () => {
  const { id, ids: [P] } = await book("P", "Q"), kept = await book("P");
  await write(mark(P, { from: null, to: MARK }), options(id, "r1", "r2"));
  await putRecord("pages", { id: `${id} lost`, bookId: id });
  expect(await removeBook(id, "r1")).toBe("changed");
  expect((await read(id)).rows.size).toBe(3);
  await expect(failing("late abort", () => removeBook(id, "r2"))).rejects.toBeInstanceOf(NotStored);
  expect((await read(id)).rows.size).toBe(3);
  expect(await removeBook(id, "r2")).toBe("stored");
  expect(await read(id)).toEqual({ book: undefined, rows: new Map() });
  expect(await removeBook(id, "r2")).toBe("gone");
  expect((await read(kept.id)).rows.size).toBe(1);
});

it("tells a book's revision: empty for an older book, none for a missing one", async () => {
  const { id } = await book("P"), old = newId();
  await putRecord("books", { id: old, title: "Old" });
  expect([await revision(id), await revision(old), await revision(newId())]).toEqual(["r1", "", undefined]);
  await expect(failing("unreachable", () => revision(id))).rejects.toThrow();
});
