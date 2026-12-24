import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { DB } from "../../src/db";
import { createLibrary, type LibraryStore } from "../../src/library";

interface TestPage { id: string; bookId: string; text: string; revision?: string; recognition?: string; checked?: boolean }
interface TestBook { id: string; title: string; pageIds: string[]; lastPage?: number }
type TestRecord = TestPage;

let n = 0, revisions = 0;
const ids = () => { n++; return { book: `book-${n}`, page: (i: number) => `book-${n}-page-${i}` }; };

/** The real device storage (on the in-memory IndexedDB), with writes that a test can hold or fail. */
function deviceStorage() {
  const held: (() => void)[] = [];
  const state = { failing: false, placesUntilFailure: Infinity, failingDeletions: false, holding: false, writes: 0 };
  const store: LibraryStore<TestPage, TestBook, TestRecord> = {
    async write(book, pages, place) {
      state.writes++;
      if (state.holding) await new Promise<void>(release => held.push(release));
      if (state.failing) throw new Error("QuotaExceededError");
      return DB.saveBook(book, pages, place);
    },
    async keepPlace(bookId, place, checked) {
      if (state.holding) await new Promise<void>(release => held.push(release));
      if (state.failing || state.placesUntilFailure-- <= 0) throw new Error("QuotaExceededError");
      return DB.keepPlace(bookId, place, checked && { id: checked.id, revision: checked.revision });
    },
    async remove(pageIds, bookId) {
      if (state.holding) await new Promise<void>(release => held.push(release));
      if (state.failingDeletions) throw new Error("QuotaExceededError");
      return DB.remove(pageIds, bookId);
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
  const library = createLibrary<TestPage, TestBook, TestRecord>({
    store: storage.store,
    encode: async (pg, bookId) => ({ ...pg, bookId, revision: `r${++revisions}` }),
    saved: (pg, rec) => { pg.revision = rec.revision; pg.checked = rec.checked; },
    superseded: (pg, newer) => superseded.push([pg, newer]),
    failed: e => failures.push(e),
    changed: bookId => changes.push(bookId),
    progress: bookId => progress.push(bookId),
  });
  return { library, storage, failures, changes, superseded, progress };
}

const storedPage = async (id: string) => (await DB.all<TestPage>("pages")).find(p => p.id === id);
const storedBook = async (id: string) => (await DB.all<TestBook>("books")).find(b => b.id === id);
const settle = () => new Promise(r => setTimeout(r, 0));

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
    const keep = { id: id.page(0), bookId: id.book, text: "keep" };
    const gone = { id: id.page(1), bookId: id.book, text: "gone" };
    await library.save(gone);
    storage.hold();
    const writing = library.save(keep);
    const waiting = library.save(gone);
    const removing = library.remove(gone);
    expect(library.isRemoved(gone)).toBe(true);
    storage.release();
    await Promise.all([writing, waiting, removing]);
    expect(await library.save(gone)).toBe("skipped");
    expect(await storedPage(gone.id)).toBeUndefined();
    expect(await storedPage(keep.id)).toBeDefined();
  });

  it("deleting a page while it is unsaved forgets it", async () => {
    const { library, storage } = setup();
    const id = ids();
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    storage.state.failing = true;
    await library.save(pg);
    storage.state.failing = false;
    await library.remove(pg);
    expect(library.hasUnsaved()).toBe(false);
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
    await library.removeBook(book, [pg]);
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

  it("a failed deletion is reported, and the page stays deleted", async () => {
    const failures: unknown[] = [];
    const id = ids();
    const library = createLibrary<TestPage, TestBook, TestRecord>({
      store: { write: async () => [], keepPlace: async () => undefined, remove: async () => { throw new Error("blocked"); } },
      encode: async pg => pg, saved: () => {}, superseded: () => {}, failed: e => failures.push(e), changed: () => {}, progress: () => {},
    });
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    await library.remove(pg);
    expect(failures).toHaveLength(1);
    expect(library.isRemoved(pg)).toBe(true);
  });

  it("a book that could not be deleted keeps everything, also what is unsaved, and can still be changed", async () => {
    const { library, storage, failures, first, second, book } = await storedPages();
    storage.state.failing = storage.state.failingDeletions = true;
    first.text = "Edited";
    await library.save(first);
    await expect(library.removeBook(book, [first, second])).rejects.toThrow("Quota");
    expect([failures.length, library.isRemoved(first), library.unsaved(book.id)]).toEqual([1, false, { book: null, pages: [first] }]);
    expect([await storedBook(book.id), (await DB.pagesOf(book.id)).length]).toEqual([book, 2]);
    storage.state.failing = false;
    expect(await library.retry(book.id)).toBe("saved");
    expect((await storedPage(first.id))?.text).toBe("Edited");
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

  for (const what of ["title", "page"]) {
    it(`a turn that also saves a ${what} that failed before stores its place once, so another tab may move on from it`, async () => {
      const { library, storage, first, second, book } = await storedPages();
      storage.state.failing = true;
      await (what === "title" ? library.saveBook({ ...book, title: "New" }) : library.save(first));
      storage.state.failing = false; storage.state.placesUntilFailure = what === "title" ? 0 : 1;
      await library.keepPlace(book.id, { pageId: second.id, updated: 6 }).catch(() => {});
      expect((await storedBook(book.id))?.lastPage).toBe(1);
      storage.state.placesUntilFailure = Infinity;
      await DB.keepPlace(book.id, { pageId: first.id, updated: 7 });   // From another tab.
      await library.save(second);
      expect((await storedBook(book.id))?.lastPage).toBe(0);
    });
  }

  it("a check that fails on its own does not bring back a place stored just before it", async () => {
    const { library, storage, first, second, book } = await storedPages();
    storage.state.failing = true;
    await library.save(first);
    storage.state.failing = false; storage.state.placesUntilFailure = 1;
    await expect(library.keepPlace(book.id, { pageId: second.id, updated: 6 }, { pg: first, current: () => true })).rejects.toThrow("Quota");
    storage.state.placesUntilFailure = Infinity;
    await DB.keepPlace(book.id, { pageId: first.id, updated: 7 });   // From another tab.
    await library.save(second);
    expect([(await storedBook(book.id))?.lastPage, first.checked]).toEqual([0, undefined]);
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
    expect([first.checked, await storedPage(first.id)]).toEqual([true, first]);
    storage.state.failing = true;
    second.text = "Edited";
    await library.save(second);
    storage.state.failing = false;
    await DB.put("pages", { ...(await storedPage(second.id))!, checked: true });
    await library.retry(second.bookId);
    expect([second.checked, await storedPage(second.id)]).toEqual([true, second]);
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
    await removed;
    expect([library.hasUnsaved(), library.held(id.book), library.heldBooks()]).toEqual([false, undefined, []]);
    expect([await later, await storedBook(id.book)]).toEqual(["skipped", undefined]);
  });
});
