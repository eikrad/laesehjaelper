import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { allBooks, openDatabase, revisionOf } from "../../src/db";

it("Asks again for a database that could not be opened, and lists the stored books", async () => {
  const open = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
    const request = { error: new Error("Not now") } as unknown as IDBOpenDBRequest;
    queueMicrotask(() => request.onerror!(new Event("error")));
    return request;
  });
  await expect(allBooks()).rejects.toThrow("Not now");
  expect(await allBooks()).toEqual([]);
  const tx = (await openDatabase()).transaction("books", "readwrite");
  tx.objectStore("books").put({ id: "b", title: "Book" });
  await new Promise(resolve => { tx.oncomplete = resolve; });
  expect(await allBooks()).toEqual([{ id: "b", title: "Book" }]);
  expect(open, "opened once, then kept").toHaveBeenCalledTimes(2);
});

it("Tells a book without a revision from one that is not there", () => {
  expect([revisionOf({ revision: "v1" }), revisionOf({}), revisionOf(undefined)]).toEqual(["v1", "", undefined]);
});
