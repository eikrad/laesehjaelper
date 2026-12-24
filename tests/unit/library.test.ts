import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { DB } from "../../src/db";
import { createLibrary, type LibraryStore } from "../../src/library";
import type { DeletedMark } from "../../src/page-undo";

interface TestPage { id: string; bookId: string; text: string; revision?: string; recognition?: string; checked?: boolean; storedCheck?: boolean; deleted?: DeletedMark }
interface TestBook { id: string; title: string; pageIds: string[]; lastPage?: number }
type TestRecord = TestPage;

let n = 0, revisions = 0;
const ids = () => { n++; return { book: `book-${n}`, page: (i: number) => `book-${n}-page-${i}` }; };

/** The real device storage (on the in-memory IndexedDB), with writes that a test can hold or fail. */
function deviceStorage() {
  const held: (() => void)[] = [];
  const state = { failing: false, failingPlaces: false, failingDeletions: false, holding: false, writes: 0 };
  const store: LibraryStore<TestPage, TestBook, TestRecord> = {
    async write(book, pages, at, deletions) {
      state.writes++;
      if (state.holding) await new Promise<void>(release => held.push(release));
      if (state.failing) throw new Error("QuotaExceededError");
      return DB.saveBook(book, pages, at, deletions);
    },
    async keepPlace(bookId, place, checked) {
      if (state.holding) await new Promise<void>(release => held.push(release));
      if (state.failing || state.failingPlaces) throw new Error("QuotaExceededError");
      return DB.keepPlace(bookId, place, checked && { id: checked.id, revision: checked.revision });
    },
    async removePage(deletion) {
      if (state.failingDeletions) throw new Error("QuotaExceededError");
      return DB.removePage(deletion);
    },
    async removeBook(bookId, pageIds) {
      if (state.holding) await new Promise<void>(release => held.push(release));
      if (state.failingDeletions) throw new Error("QuotaExceededError");
      return DB.removeBook(bookId, pageIds);
    },
  };
  return {
    store, state,
    hold() { state.holding = true; },
    release() { state.holding = false; held.splice(0).forEach(r => r()); },
    /** Let the oldest held write through; later ones are still held. */
    next() { held.shift()?.(); },
    waiting: () => held.length,
  };
}

function setup() {
  const storage = deviceStorage();
  const failures: unknown[] = [];
  const changes: string[] = [];
  const superseded: [TestPage, TestRecord | null][] = [];
  const progress: string[] = [];
  /** Pages whose picture cannot be made ready for saving. */
  const broken = new Set<TestPage>();
  const library = createLibrary<TestPage, TestBook, TestRecord>({
    store: storage.store,
    encode: async ({ storedCheck, ...pg }, bookId) => {
      if ([...broken].some(b => b.id === pg.id)) throw new Error("No picture");
      return { ...pg, bookId, revision: `r${++revisions}` };
    },
    saved: (pg, rec) => { pg.revision = rec.revision; pg.checked = rec.checked; if (rec.checked) pg.storedCheck = true; else delete pg.storedCheck; },
    superseded: (pg, newer) => superseded.push([pg, newer]),
    failed: e => failures.push(e),
    changed: bookId => changes.push(bookId),
    progress: bookId => progress.push(bookId),
  });
  return { library, storage, failures, changes, superseded, progress, broken };
}

const storedPage = async (id: string) => (await DB.all<TestPage>("pages")).find(p => p.id === id);
const storedBook = async (id: string) => (await DB.all<TestBook>("books")).find(b => b.id === id);
const settle = () => new Promise(r => setTimeout(r, 0));
/** Delete a page as the app does: marked, and gone from its book's list. Returns the book without it. */
let deadline = 0;
function deleted(book: TestBook, pg: TestPage): TestBook {
  pg.deleted = { until: ++deadline, index: book.pageIds.indexOf(pg.id) };
  return { ...book, pageIds: book.pageIds.filter(id => id !== pg.id) };
}

describe("Library", () => {
  it("saves an accepted page together with its book record", async () => {
    const { library } = setup();
    const id = ids();
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    const book = { id: id.book, title: "", pageIds: [pg.id] };
    expect(await library.saveBook(book, [pg])).toBe("saved");
    expect(await storedPage(pg.id)).toMatchObject({ bookId: id.book });
    expect(await storedBook(id.book)).toMatchObject({ pageIds: [pg.id] });
  });

  it("keeps the book record as it was when saving was asked for", async () => {
    const { library, storage } = setup();
    const id = ids();
    const book = { id: id.book, title: "Before", pageIds: [] as string[] };
    storage.hold();
    const saving = library.saveBook(book);
    book.title = "After";
    storage.release();
    await saving;
    expect(await storedBook(id.book)).toMatchObject({ title: "Before" });
  });

  it("marks a page unsaved when its write fails, and reports the failure", async () => {
    const { library, storage, failures, changes } = setup();
    const id = ids();
    const pg = { id: id.page(0), bookId: id.book, text: "Fixed text" };
    storage.state.failing = true;
    expect(await library.save(pg)).toBe("unsaved");
    expect(library.isUnsaved(pg)).toBe(true);
    expect(library.hasUnsaved()).toBe(true);
    expect(library.unsavedBookIds()).toEqual([id.book]);
    expect(failures).toHaveLength(1);
    expect(changes).toContain(id.book);
  });

  it("a later successful save of the same book also saves its unsaved pages", async () => {
    const { library, storage } = setup();
    const id = ids();
    const first = { id: id.page(0), bookId: id.book, text: "first" };
    const second = { id: id.page(1), bookId: id.book, text: "second" };
    storage.state.failing = true;
    await library.save(first);
    first.text = "first, corrected while unsaved";
    storage.state.failing = false;
    expect(await library.save(second)).toBe("saved");
    expect(await storedPage(first.id)).toMatchObject({ text: "first, corrected while unsaved" });
    expect(library.isUnsaved(first)).toBe(false);
    expect(library.hasUnsaved()).toBe(false);
  });

  it("retry saves the unsaved record of a new book and its first page", async () => {
    const { library, storage, changes } = setup();
    const id = ids();
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    storage.state.failing = true;
    await library.saveBook({ id: id.book, title: "New", pageIds: [pg.id] }, [pg]);
    expect(library.unsaved(id.book)).toEqual({ book: { id: id.book, title: "New", pageIds: [pg.id] }, pages: [pg] });
    storage.state.failing = false;
    changes.length = 0;
    expect(await library.retry(id.book)).toBe("saved");
    expect(await storedBook(id.book)).toMatchObject({ title: "New", pageIds: [pg.id] });
    expect(await storedPage(pg.id)).toBeDefined();
    expect(library.unsaved(id.book)).toBeUndefined();
    expect(changes).toContain(id.book);
  });

  it("a newer book record replaces an unsaved older one", async () => {
    const { library, storage } = setup();
    const id = ids();
    storage.state.failing = true;
    await library.saveBook({ id: id.book, title: "Old", pageIds: [] });
    storage.state.failing = false;
    await library.saveBook({ id: id.book, title: "New", pageIds: [] });
    expect(await storedBook(id.book)).toMatchObject({ title: "New" });
    expect(library.hasUnsaved()).toBe(false);
  });

  it("a deleted page is never written by a save that was waiting or comes later", async () => {
    const { library, storage } = setup();
    const id = ids();
    const keep: TestPage = { id: id.page(0), bookId: id.book, text: "keep" };
    const gone: TestPage = { id: id.page(1), bookId: id.book, text: "gone" };
    await library.save(gone);
    storage.hold();
    const writing = library.save(keep);
    deleted({ id: id.book, title: "", pageIds: [keep.id, gone.id] }, gone);
    const waiting = library.save(gone);
    const removing = library.purge(gone);
    expect([library.isFinal(gone), library.isRemoved(gone)], "decided at once, not done yet").toEqual([true, false]);
    storage.release();
    await Promise.all([writing, waiting, removing]);
    expect([library.isFinal(gone), library.isRemoved(gone)]).toEqual([false, true]);
    expect(await library.save(gone)).toBe("skipped");
    expect(await storedPage(gone.id)).toBeUndefined();
    expect(await storedPage(keep.id)).toBeDefined();
  });

  it("a deleted page that never reached the device is given up at the end of its Undo time", async () => {
    const { library, storage, failures } = setup();
    const id = ids();
    const pg: TestPage = { id: id.page(0), bookId: id.book, text: "" };
    storage.state.failing = true;
    await library.save(pg);
    deleted({ id: id.book, title: "", pageIds: [pg.id] }, pg);
    expect(library.hasUnsaved(), "it can still be brought back").toBe(true);
    await library.purge(pg);
    expect([library.hasUnsaved(), library.isRemoved(pg), failures.length], "nothing to store, so nothing to refuse").toEqual([false, true, 1]);
  });

  it("deleting a book discards its unsaved pages and blocks later writes to it", async () => {
    const { library, storage } = setup();
    const id = ids();
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    const book = { id: id.book, title: "", pageIds: [pg.id] };
    await library.saveBook(book, [pg]);
    storage.state.failing = true;
    await library.save(pg);
    storage.state.failing = false;
    expect(await library.removeBook(book, [pg])).toBe(true);
    expect(library.hasUnsaved()).toBe(false);
    expect(await library.saveBook(book, [pg])).toBe("skipped");
    expect(await storedBook(id.book)).toBeUndefined();
    expect(await storedPage(pg.id)).toBeUndefined();
  });

  it("writes for one book are stored in the order they were asked for", async () => {
    const { library, storage } = setup();
    const id = ids();
    const pg = { id: id.page(0), bookId: id.book, text: "one" };
    storage.hold();
    const first = library.save(pg);
    await settle();
    pg.text = "two";
    const second = library.save({ ...pg });
    storage.release();
    await settle();
    storage.release();
    await Promise.all([first, second]);
    expect(await storedPage(pg.id)).toMatchObject({ text: "two" });
  });

  it("skips a page whose encoding says it changed meanwhile", async () => {
    const storage = deviceStorage();
    const id = ids();
    const library = createLibrary<TestPage, TestBook, TestRecord>({
      store: storage.store, encode: async () => null, saved: () => {}, superseded: () => {}, failed: () => {}, changed: () => {}, progress: () => {},
    });
    expect(await library.save({ id: id.page(0), bookId: id.book, text: "" })).toBe("skipped");
    expect(storage.state.writes).toBe(0);
  });

  it("keeps a page unsaved when its picture could not be made ready for saving", async () => {
    const { library, storage, failures, changes, broken } = setup();
    const id = ids();
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    broken.add(pg);
    expect(await library.save(pg)).toBe("unsaved");
    expect([library.isUnsaved(pg), failures.length, changes, storage.state.writes]).toEqual([true, 1, [id.book], 0]);
    expect(await storedPage(pg.id), "never without its picture").toBeUndefined();
  });

  it("keeps the other pages and the book record unsaved when one page cannot be made ready", async () => {
    const { library, storage, superseded, broken } = setup();
    const id = ids();
    const page = (i: number): TestPage => ({ id: id.page(i), bookId: id.book, text: `Page ${i}` });
    const [before, bad, after] = [page(0), page(1), page(2)];
    const book = { id: id.book, title: "Title", pageIds: [before.id, bad.id, after.id] };
    await library.saveBook(book, [before, bad, after]);
    for (const pg of [before, bad, after]) pg.text = "Corrected";
    broken.add(bad);
    expect(await library.saveBook({ ...book, title: "New" }, [before, bad, after])).toBe("unsaved");
    expect(library.unsaved(id.book)).toEqual({ book: { ...book, title: "New" }, pages: [before, bad, after] });
    expect(storage.state.writes).toBe(1);
    // Every one of them is still an adult's change: it is stored although another tab has changed the page since.
    for (const pg of [before, bad, after]) await DB.put("pages", { ...pg, text: "From another tab", revision: "other" });
    broken.clear();
    expect(await library.retry(id.book)).toBe("saved");
    expect([(await DB.pagesOf<TestPage>(id.book)).map(p => p.text), (await storedBook(id.book))?.title, superseded]).toEqual([["Corrected", "Corrected", "Corrected"], "New", []]);
    expect(library.hasUnsaved()).toBe(false);
  });

  it("a failed deletion is reported, and the page can be removed later", async () => {
    const { library, storage, failures } = setup();
    const id = ids(), pg: TestPage = { id: id.page(0), bookId: id.book, text: "" }, other: TestPage = { id: id.page(1), bookId: id.book, text: "" };
    const book = { id: id.book, title: "", pageIds: [pg.id, other.id] };
    await library.saveBook(book, [pg, other]);
    await library.saveBook(deleted(book, pg), [pg]);
    storage.state.failingDeletions = true;
    await library.purge(pg);
    expect([failures.length, library.isRemoved(pg), library.isFinal(pg)], "Undo stays over").toEqual([1, false, true]);
    storage.state.failingDeletions = false;
    await library.purge((await storedPage(pg.id))!);   // As when the book is opened again.
    expect([failures.length, library.isRemoved(pg), await storedPage(pg.id)]).toEqual([1, true, undefined]);
  });

  it("a book that could not be deleted keeps everything, also what is unsaved, and can still be changed", async () => {
    const { library, storage, failures, first, second, book } = await storedPages();
    storage.state.failing = storage.state.failingDeletions = true;
    first.text = "Edited";
    await library.save(first);
    expect(await library.removeBook(book, [first, second])).toBe(false);
    expect([failures.length, library.isRemoved(first), library.unsaved(book.id)]).toEqual([2, false, { book: null, pages: [first] }]);
    expect([await storedBook(book.id), (await DB.pagesOf(book.id)).length]).toEqual([book, 2]);
    storage.state.failing = false;
    expect(await library.retry(book.id)).toBe("saved");
    expect((await storedPage(first.id))?.text).toBe("Edited");
  });

  it("deleting a book takes along its pages whose own deletion has not reached the device", async () => {
    const { library, storage, first, second, book } = await storedPages();
    await library.saveBook(deleted(book, first), [first]);
    storage.state.failingDeletions = true;
    await library.purge(first);
    storage.state.failingDeletions = false;
    expect(await library.removeBook({ ...book, pageIds: [second.id] }, [second])).toBe(true);
    expect([await storedBook(book.id), await DB.pagesOf(book.id)]).toEqual([undefined, []]);
  });

  it("a page brought back in another tab stays, however the deletion ended here", async () => {
    const { library, first, book } = await storedPages();
    await library.saveBook(deleted(book, first), [first]);
    const restored = { ...(await storedPage(first.id))!, deleted: undefined, revision: "other" };
    await DB.put("pages", restored);
    await library.purge(first);
    expect(await storedPage(first.id)).toEqual(restored);
    expect([library.isRemoved(first), library.isFinal(first), library.hasUnsaved()]).toEqual([false, false, false]);
  });

  it("nothing is removed without a mark", async () => {
    const { library, first } = await storedPages();
    await library.purge(first);
    expect(await storedPage(first.id)).toBeDefined();
  });

  describe("A deletion the device could not mark, at the end of its Undo time", () => {
    /** A book whose first page was deleted while the device refused to store anything. */
    async function refusedDeletion(storedCheck = false) {
      const all = await storedPages();
      const third: TestPage = { id: `${all.book.id}-page-2`, bookId: all.book.id, text: "third" };
      const book = { ...all.book, pageIds: [...all.book.pageIds, third.id] };
      await all.library.saveBook(book, [third]);
      if (storedCheck) await all.library.keepPlace(book.id, { pageId: all.first.id, updated: 1 }, { pg: all.first, current: always });
      all.storage.state.failing = true;
      const short = deleted(book, all.first);
      await all.library.saveBook(short, [all.first]);
      expect(all.library.unsaved(book.id)).toEqual({ book: short, pages: [all.first] });
      return { ...all, third, book, short };
    }
    const listed = async (id: string) => (await storedBook(id))?.pageIds;

    it("is stored on its own, without the page's picture, and settles", async () => {
      for (const storedCheck of [false, true]) {
        const { library, first, second, third, book, broken } = await refusedDeletion(storedCheck);
        broken.add(first);
        if (storedCheck) first.checked = undefined;   // Recognised again here; the device could not store that either.
        await library.purge(first);   // Whole pages are still refused.
        expect([await storedPage(first.id), await listed(book.id)]).toEqual([undefined, [second.id, third.id]]);
        expect([library.isRemoved(first), library.hasUnsaved()]).toEqual([true, false]);
      }
    });

    it("keeps what another tab has changed in the book, and does not bring back this tab's older details", async () => {
      const { library, storage, first, second, third, book } = await refusedDeletion();
      const added = { id: `${book.id}-added`, bookId: book.id, text: "added" };
      await DB.saveBook({ ...book, title: "Renamed", pageIds: [third.id, first.id, second.id, added.id] }, [{ page: added, base: undefined }]);
      await library.purge(first);
      storage.state.failing = false;
      await library.save(second);
      expect(await storedBook(book.id)).toMatchObject({ title: "Renamed", pageIds: [third.id, second.id, added.id] });
    });

    it("keeps a title and a correction that failed to save as well, and stores them when it can", async () => {
      const { library, storage, first, second, third, short, book } = await refusedDeletion();
      const title = { ...short, title: "New title" };
      second.text = "Edited";
      await library.saveBook(title); await library.save(second);
      await library.purge(first);
      expect(await storedBook(book.id)).toMatchObject({ title: "Title", pageIds: [second.id, third.id] });
      expect(library.unsaved(book.id)).toEqual({ book: title, pages: [second] });
      storage.state.failing = false;
      await library.retry(book.id);
      expect([(await storedBook(book.id))?.title, (await storedPage(second.id))?.text, library.hasUnsaved()]).toEqual(["New title", "Edited", false]);
    });

    it("stays a deletion while the device refuses everything, and is done with the next save, without storing the page first", async () => {
      const { library, storage, failures, first, second, third, book, broken } = await refusedDeletion();
      storage.state.failingDeletions = true;
      broken.add(first);
      const before = await storedPage(first.id);
      await library.purge(first);
      expect([library.hasUnsaved(), library.isRemoved(first), library.isFinal(first), library.held(book.id)?.pages]).toEqual([true, false, true, [first]]);
      expect([await storedPage(first.id), await listed(book.id)], "the page and the list stay together").toEqual([before, book.pageIds]);
      storage.state.failing = false;
      second.text = "Edited";
      expect(await library.save(second), "not even the list without the page").toBe("unsaved");
      expect([await listed(book.id), (await storedPage(second.id))?.text]).toEqual([book.pageIds, "second"]);
      const reported = failures.length;
      storage.state.failingDeletions = false;
      expect(await library.save(second)).toBe("saved");
      expect([await storedPage(first.id), await listed(book.id), (await storedPage(second.id))?.text]).toEqual([undefined, [second.id, third.id], "Edited"]);
      expect([library.hasUnsaved(), failures.length]).toEqual([false, reported]);
    });

    for (const [what, change] of [["changed", { text: "From another tab", revision: "other" }], ["checked", { checked: true }]] as const) {
      it(`gives way to a page another tab has ${what} since, also when saving works again`, async () => {
        const { library, storage, first, second, book } = await refusedDeletion();
        const newer = { ...(await storedPage(first.id))!, ...change };
        await DB.put("pages", newer);
        await library.purge(first);
        expect([await storedPage(first.id), await listed(book.id), library.hasUnsaved()]).toEqual([newer, book.pageIds, false]);
        storage.state.failing = false;
        await library.save(second);
        expect([await storedPage(first.id), library.isRemoved(first)]).toEqual([newer, false]);
      });
    }

    it("does nothing after Undo, which is stored with the next save", async () => {
      const { library, storage, first, second, book } = await refusedDeletion();
      const asDeleted = { ...first };
      first.deleted = undefined;
      await library.saveBook(book, [first]);
      await library.purge(asDeleted);
      expect([library.held(book.id)?.pages, await listed(book.id)]).toEqual([[first], book.pageIds]);
      storage.state.failing = false;
      await library.save(second);
      expect([(await storedPage(first.id))?.deleted, await listed(book.id), library.hasUnsaved()]).toEqual([undefined, book.pageIds, false]);
    });

    it("waits for another page to be stored: the device never has the book without any", async () => {
      const { library, storage } = setup(), id = ids();
      const first: TestPage = { id: id.page(0), bookId: id.book, text: "first" }, second: TestPage = { id: id.page(1), bookId: id.book, text: "second" };
      const book = { id: id.book, title: "Title", pageIds: [first.id] };
      await library.saveBook(book, [first]);
      storage.state.failing = true;
      const both = { ...book, pageIds: [first.id, second.id] };
      await library.saveBook(both, [second]);
      await library.saveBook(deleted(both, first), [first]);
      await library.purge(first);
      expect([await listed(id.book), !!await storedPage(first.id), library.hasUnsaved()]).toEqual([[first.id], true, true]);
      storage.state.failing = false;
      await library.retry(id.book);
      expect([await listed(id.book), await storedPage(first.id), !!await storedPage(second.id), library.hasUnsaved()]).toEqual([[second.id], undefined, true, false]);
      expect(library.isRemoved(first)).toBe(true);
    });
  });

  /** A stored book with two pages. */
  async function storedPages() {
    const all = setup(), id = ids();
    const first: TestPage = { id: id.page(0), bookId: id.book, text: "first" }, second: TestPage = { id: id.page(1), bookId: id.book, text: "second" };
    const book = { id: id.book, title: "Title", pageIds: [first.id, second.id] };
    await all.library.saveBook(book, [first, second]);
    return { ...all, first, second, book };
  }
  const always = () => true;

  it("checks a page after its own earlier edits, and saves the place", async () => {
    const { library, first, second, book } = await storedPages();
    first.text = "Edited";
    library.save(first);
    expect(await library.keepPlace(book.id, { pageId: second.id, updated: 5 }, { pg: first, current: always })).toBeUndefined();
    expect(first.checked).toBe(true);
    expect(await storedPage(first.id)).toMatchObject({ text: "Edited", checked: true, revision: first.revision });
    expect(await storedBook(book.id)).toEqual({ ...book, lastPage: 1, updated: 5 });
  });

  it("does not check a page that another tab changed or deleted, nor one that has changed here", async () => {
    const { library, first, book } = await storedPages();
    const place = { pageId: first.id, updated: 5 };
    expect(await library.keepPlace(book.id, place, { pg: first, current: () => false })).toBeUndefined();
    expect((await storedPage(first.id))?.checked).toBeUndefined();
    const newer = { ...first, text: "From another tab", revision: "other" };
    await DB.put("pages", newer);
    expect(await library.keepPlace(book.id, place, { pg: first, current: always })).toEqual(newer);
    expect(await storedPage(first.id)).toEqual(newer);
    await DB.del("pages", first.id);
    expect(await library.keepPlace(book.id, place, { pg: first, current: always })).toBeNull();
    expect([first.checked, library.hasUnsaved()]).toEqual([undefined, false]);
  });

  it("a check that fails is given up; only the place is stored with the next save", async () => {
    const { library, storage, first, second, book } = await storedPages();
    storage.state.failing = true;
    await expect(library.keepPlace(book.id, { pageId: second.id, updated: 5 }, { pg: first, current: always })).rejects.toThrow("Quota");
    expect([first.checked, library.hasUnsaved()]).toEqual([undefined, false]);
    storage.state.failing = false;
    const newer = { ...first, text: "From another tab", revision: "other" };
    await DB.put("pages", newer);
    second.text = "Edited";
    await library.save(second);
    expect([await storedPage(first.id), (await storedPage(second.id))?.text, (await storedBook(book.id))?.lastPage]).toEqual([newer, "Edited", 1]);
  });

  it("a book record saved later takes the waiting place along, and no other", async () => {
    const { library, storage, first, second, book } = await storedPages();
    storage.state.failing = true;
    await library.keepPlace(book.id, { pageId: second.id, updated: 5 }).catch(() => {});
    storage.state.failing = false;
    await library.saveBook({ ...book, title: "New", lastPage: 0 });
    expect(await storedBook(book.id)).toMatchObject({ title: "New", lastPage: 1 });
    await DB.keepPlace(book.id, { pageId: first.id, updated: 6 });   // From another tab.
    await library.save(first);
    expect((await storedBook(book.id))?.lastPage, "stored once").toBe(0);
  });

  it("stores the place chosen last after a title and a place both failed to save", async () => {
    const { library, storage, first, second, book } = await storedPages();
    storage.state.failing = true;
    await library.saveBook({ ...book, title: "New", lastPage: 0 }, [], { pageId: first.id, updated: 5 });
    await library.keepPlace(book.id, { pageId: second.id, updated: 6 }).catch(() => {});
    storage.state.failing = false;
    await library.save(first);
    expect(await storedBook(book.id)).toMatchObject({ title: "New", lastPage: 1 });
  });

  it("a turn that saves what failed before brings its own place, also when the place alone is refused then", async () => {
    const { library, storage, first, second, book } = await storedPages();
    storage.state.failing = true;
    await library.saveBook({ ...book, title: "New" }, [], { pageId: first.id, updated: 5 });
    storage.state.failing = false; storage.state.failingPlaces = true;
    await library.keepPlace(book.id, { pageId: second.id, updated: 6 }).catch(() => {});
    expect(await storedBook(book.id)).toMatchObject({ title: "New", lastPage: 1 });
    expect(library.hasUnsaved()).toBe(false);
  });

  it("a save never takes along a position chosen after it", async () => {
    const { library, storage, first, second, book } = await storedPages();
    storage.hold();
    const title = library.saveBook({ ...book, title: "New" }), place = library.keepPlace(book.id, { pageId: second.id, updated: 6 });
    await settle(); storage.next(); await title;
    expect(await storedBook(book.id)).toMatchObject({ title: "New", lastPage: 0 });
    await expect.poll(() => storage.waiting()).toBe(1);
    storage.state.failing = true; storage.release(); await place.catch(() => {});
    storage.state.failing = false;
    await library.save(first);
    expect((await storedBook(book.id))?.lastPage).toBe(1);
  });

  it("saves unsaved changes before a check, and checks nothing while they cannot be saved", async () => {
    const { library, storage, first, second, book } = await storedPages();
    storage.state.failing = true;
    first.text = "Edited";
    await library.save(first);
    const check = () => library.keepPlace(book.id, { pageId: second.id, updated: 5 }, { pg: first, current: always });
    await expect(check()).rejects.toThrow("could not be saved");
    expect([first.checked, library.isUnsaved(first)]).toEqual([undefined, true]);
    storage.state.failing = false;
    expect(await check()).toBeUndefined();
    expect(library.hasUnsaved()).toBe(false);
    expect(await storedPage(first.id)).toMatchObject({ text: "Edited", checked: true });
  });

  it("keeps no place of a deleted book", async () => {
    const { library, first, second, book } = await storedPages();
    const removed = library.removeBook(book, [first, second]);
    expect(await library.keepPlace(book.id, { pageId: first.id, updated: 5 }, { pg: first, current: always })).toBeUndefined();
    await removed;
    expect([first.checked, await storedPage(first.id), await storedBook(book.id)]).toEqual([undefined, undefined, undefined]);
  });

  it("an edit keeps the check another tab has saved for the same text, also when it is stored only later", async () => {
    const { library, storage, first, second } = await storedPages();
    await DB.put("pages", { ...(await storedPage(first.id))!, checked: true });
    first.text = "Edited";
    expect(await library.save(first)).toBe("saved");
    expect([first.checked, { ...(await storedPage(first.id)), storedCheck: true }]).toEqual([true, first]);
    storage.state.failing = true;
    second.text = "Edited";
    await library.save(second);
    storage.state.failing = false;
    await DB.put("pages", { ...(await storedPage(second.id))!, checked: true });
    await library.retry(second.bookId);
    expect([second.checked, { ...(await storedPage(second.id)), storedCheck: true }]).toEqual([true, second]);
  });

  it("a page recognised again never takes over the check of its earlier text, also when the first save failed", async () => {
    const { library, storage, first } = await storedPages();
    await DB.put("pages", { ...(await storedPage(first.id))!, checked: true });
    Object.assign(first, { recognition: "again" });
    storage.state.failing = true;
    await library.save(first);
    storage.state.failing = false;
    first.text = "Recognised again";
    await library.save(first);
    expect([first.checked, (await storedPage(first.id))?.checked, (await storedPage(first.id))?.text]).toEqual([undefined, undefined, "Recognised again"]);
  });

  /** Another tab stores a new version of a page. */
  async function elsewhere(pg: TestPage) {
    const newer = { ...pg, text: "From another tab", revision: `other-${pg.id}` };
    await DB.put("pages", newer);
    return newer;
  }

  it("a recognition result never replaces a newer page, also when it is stored only later", async () => {
    const { library, storage, superseded, first, second } = await storedPages();
    first.text = second.text = "Recognised";
    const newer = await elsewhere(first);
    expect(await library.saveResult(first)).toBe("superseded");
    expect([superseded, await storedPage(first.id), library.hasUnsaved()]).toEqual([[[first, newer]], newer, false]);
    storage.state.failing = true;
    expect(await library.saveResult(second)).toBe("unsaved");
    storage.state.failing = false;
    await DB.del("pages", second.id);
    await library.retry(second.bookId);
    expect([superseded[1], await storedPage(second.id), library.hasUnsaved()]).toEqual([[second, null], undefined, false]);
  });

  it("a recognition result is stored on the page it was made from, and a new page as well", async () => {
    const { library, storage, first, superseded } = await storedPages();
    first.text = "Recognised";
    expect(await library.saveResult(first)).toBe("saved");
    const id = ids(), pg: TestPage = { id: id.page(0), bookId: id.book, text: "" };
    storage.state.failing = true;
    await library.save(pg);
    storage.state.failing = false;
    pg.text = "Recognised";
    expect(await library.saveResult(pg)).toBe("saved");
    expect([await storedPage(first.id), await storedPage(pg.id), superseded]).toEqual([first, pg, []]);
  });

  it("an adult's change that waits to be stored is not given up for a recognition result", async () => {
    const { library, storage, first } = await storedPages();
    storage.state.failing = true;
    first.text = "Corrected";
    await library.save(first);
    storage.state.failing = false;
    await elsewhere(first);
    expect(await library.saveResult(first)).toBe("saved");
    expect(await storedPage(first.id)).toMatchObject({ text: "Corrected" });
  });

  it("a newer page elsewhere is not shown over a change made here meanwhile, which is stored", async () => {
    const { library, storage, superseded, first } = await storedPages();
    await elsewhere(first);
    storage.hold();
    const result = library.saveResult(first);
    await settle();
    first.text = "Corrected";
    const edit = library.save(first);
    storage.release();
    expect([await result, await edit, superseded]).toEqual(["superseded", "saved", []]);
    expect(await storedPage(first.id)).toMatchObject({ text: "Corrected" });
  });
});

describe("Outstanding work", () => {
  /** A book with two stored pages. */
  async function storedPages() {
    const all = setup(), id = ids();
    const first: TestPage = { id: id.page(0), bookId: id.book, text: "First" }, second: TestPage = { id: id.page(1), bookId: id.book, text: "Second" };
    const book = { id: id.book, title: "Stored", pageIds: [first.id, second.id] };
    await all.library.saveBook(book, [first, second]);
    all.progress.length = 0;
    return { ...all, id, first, second, book };
  }
  /** Let the write that is held now through, and hold the next one. */
  async function releaseOne(storage: ReturnType<typeof deviceStorage>) { await settle(); storage.next(); await expect.poll(() => storage.waiting()).toBe(1); }

  it("a new book and its page are held from the moment saving is asked for until it is stored", async () => {
    const { library, storage, progress } = setup(), id = ids();
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    storage.hold();
    const saving = library.saveBook({ id: id.book, title: "New", pageIds: [pg.id] }, [pg]);
    expect(library.hasUnsaved()).toBe(true);
    expect(library.held(id.book)).toEqual({ book: { id: id.book, title: "New", pageIds: [pg.id] }, pages: [pg] });
    expect(library.held(id.book)!.pages[0], "the very page, not a copy").toBe(pg);
    expect(library.heldBooks().map(b => b.id)).toEqual([id.book]);
    expect([library.saving(id.book), library.isUnsaved(pg), library.unsaved(id.book)], "on its way, not failed").toEqual(["other", false, undefined]);
    await settle(); storage.release();
    await saving;
    expect([library.hasUnsaved(), library.held(id.book), library.heldBooks(), library.saving(id.book)]).toEqual([false, undefined, [], null]);
    expect(progress).toEqual([id.book, id.book]);
  });

  it("a newer title stays held when an older one has been stored", async () => {
    const { library, storage, book, id } = await storedPages();
    storage.hold();
    const older = library.saveBook({ ...book, title: "Older" }), newer = library.saveBook({ ...book, title: "Newer" });
    expect(library.held(id.book)?.book?.title).toBe("Newer");
    await releaseOne(storage); await older;
    expect((await storedBook(id.book))?.title).toBe("Older");
    expect([library.hasUnsaved(), library.held(id.book)?.book?.title]).toEqual([true, "Newer"]);
    storage.release(); await newer;
    expect([library.hasUnsaved(), library.held(id.book)]).toEqual([false, undefined]);
  });

  it("checks are told apart from other work, also while only one of two is stored, and keep their pages held", async () => {
    const { library, storage, id, first, second } = await storedPages();
    storage.hold();
    const check = (pg: TestPage) => library.keepPlace(id.book, { pageId: pg.id, updated: 1 }, { pg, current: () => true });
    const one = check(first), two = check(second);
    expect(library.saving(id.book)).toBe("check");
    await releaseOne(storage); await one;
    expect([first.checked, library.saving(id.book), library.held(id.book)?.pages]).toEqual([true, "check", [second]]);
    storage.release(); await two;
    expect([library.saving(id.book), library.hasUnsaved()]).toEqual([null, false]);
  });

  it("corrections and recognition results are held as well", async () => {
    const { library, storage, id, first, second } = await storedPages();
    storage.hold();
    const saves = [library.save(first), library.saveResult(second)];
    expect([library.hasUnsaved(), library.held(id.book)]).toEqual([true, { book: null, pages: [first, second] }]);
    await settle(); storage.release(); await Promise.all(saves);
    expect(library.hasUnsaved()).toBe(false);
  });

  it("a page is held only as long as the device has nothing newer of it, whatever is to be done to it", async () => {
    const { library, storage, id, first, second } = await storedPages();
    const added: TestPage = { id: id.page(2), bookId: id.book, text: "Added" };
    const records = async () => (await DB.pagesOf<TestPage>(id.book));
    const pagesHeld = async (stored?: TestPage[]) => library.held(id.book, stored ?? await records())?.pages ?? [];
    storage.hold();
    const work = [
      library.keepPlace(id.book, { pageId: first.id, updated: 1 }, { pg: first, current: () => true }),
      library.save(second), library.saveResult(second), library.save(added),
    ];
    expect(await pagesHeld(), "a page the device has never had is new").toEqual([first, second, added]);
    const changed = (await records()).map(r => ({ ...r, revision: "another tab's" }));
    expect(await pagesHeld(changed)).toEqual([added]);
    expect(await pagesHeld([]), "deleted elsewhere").toEqual([added]);
    await settle(); storage.release(); await Promise.all(work);
  });

  it("a page stored before pages had revisions is held while it still has none", async () => {
    const { library, storage } = setup(), id = ids();
    const pg: TestPage = { id: id.page(0), bookId: id.book, text: "Old", revision: "" };
    storage.hold();
    const saving = library.save(pg);
    expect(library.held(id.book, [{ id: pg.id }])?.pages).toEqual([pg]);
    expect(library.held(id.book, [{ id: pg.id, revision: "r" }])).toBeUndefined();
    await settle(); storage.release(); await saving;
  });

  it("a page that failed to save is held in any case: it is nowhere else", async () => {
    const { library, storage, id, first } = await storedPages();
    storage.state.failing = true;
    await library.save(first);
    expect(library.held(id.book, [{ id: first.id, revision: "another tab's" }])?.pages).toEqual([first]);
  });

  it("where a book was left is no work to be lost", async () => {
    const { library, storage, id, first, progress } = await storedPages();
    storage.hold();
    const place = library.keepPlace(id.book, { pageId: first.id, updated: 1 });
    expect([library.hasUnsaved(), library.held(id.book), library.saving(id.book), progress]).toEqual([false, undefined, null, []]);
    await settle(); storage.release(); await place;
  });

  it("work that fails goes over to the unsaved pages without a gap, and newer work comes before it", async () => {
    const { library, storage, id, book, first } = await storedPages();
    storage.state.failing = true;
    expect(await library.saveBook({ ...book, title: "Failed" }, [first])).toBe("unsaved");
    expect([library.hasUnsaved(), library.saving(id.book), library.held(id.book)?.book?.title]).toEqual([true, null, "Failed"]);
    storage.state.failing = false; storage.hold();
    const again = library.saveBook({ ...book, title: "Newer" });
    expect(library.held(id.book)).toMatchObject({ book: { title: "Newer" }, pages: [first] });
    await settle(); storage.release(); await again;
    expect([library.hasUnsaved(), library.held(id.book)]).toEqual([false, undefined]);
  });

  it("work is stored and settles even if showing its progress fails", async () => {
    const storage = deviceStorage(), id = ids();
    const library = createLibrary<TestPage, TestBook, TestRecord>({
      store: storage.store, encode: async pg => pg, saved: () => {}, superseded: () => {}, failed: () => {}, changed: () => {},
      progress: () => { throw new Error("Cannot draw"); },
    });
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    await expect(library.saveBook({ id: id.book, title: "", pageIds: [pg.id] }, [pg])).rejects.toThrow("Cannot draw");
    await expect.poll(() => library.hasUnsaved()).toBe(false);
    expect(await storedPage(pg.id)).toBeDefined();
  });

  it("one book's work says nothing about another book, and a deleted book has none once it is deleted", async () => {
    const { library, storage, id, book } = await storedPages();
    storage.hold();
    const saving = library.saveBook(book);
    expect([library.saving("another"), library.held("another")]).toEqual([null, undefined]);
    const removed = library.removeBook(book, []), later = library.saveBook({ ...book, title: "Later" });
    await releaseOne(storage); await saving;
    expect([library.hasUnsaved(), library.held(id.book)?.book?.title], "the deletion can still fail").toEqual([true, "Later"]);
    storage.release();
    expect(await removed).toBe(true);
    expect([library.hasUnsaved(), library.held(id.book), library.heldBooks()]).toEqual([false, undefined, []]);
    expect([await later, await storedBook(id.book)]).toEqual(["skipped", undefined]);
  });
});
