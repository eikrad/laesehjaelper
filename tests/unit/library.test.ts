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
  const state = { failing: false, holding: false, writes: 0 };
  const store: LibraryStore<TestPage, TestBook, TestRecord> = {
    async write(book, pages) {
      state.writes++;
      if (state.holding) await new Promise<void>(release => held.push(release));
      if (state.failing) throw new Error("QuotaExceededError");
      return DB.saveBook(book, pages);
    },
    async keepPlace(bookId, place, checked) {
      if (state.holding) await new Promise<void>(release => held.push(release));
      if (state.failing) throw new Error("QuotaExceededError");
      return DB.keepPlace(bookId, place, checked && { id: checked.id, revision: checked.revision });
    },
    async remove(pageIds, bookId) {
      for (const id of pageIds) await DB.del("pages", id);
      if (bookId) await DB.del("books", bookId);
    },
  };
  return {
    store, state,
    hold() { state.holding = true; },
    release() { state.holding = false; held.splice(0).forEach(r => r()); },
  };
}

function setup() {
  const storage = deviceStorage();
  const failures: unknown[] = [];
  const changes: string[] = [];
  const superseded: [TestPage, TestRecord | null][] = [];
  const library = createLibrary<TestPage, TestBook, TestRecord>({
    store: storage.store,
    encode: async (pg, bookId) => ({ ...pg, bookId, revision: `r${++revisions}` }),
    saved: (pg, rec) => { pg.revision = rec.revision; pg.checked = rec.checked; },
    superseded: (pg, newer) => superseded.push([pg, newer]),
    failed: e => failures.push(e),
    changed: bookId => changes.push(bookId),
  });
  return { library, storage, failures, changes, superseded };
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
      store: storage.store, encode: async () => null, saved: () => {}, superseded: () => {}, failed: () => {}, changed: () => {},
    });
    expect(await library.save({ id: id.page(0), bookId: id.book, text: "" })).toBe("skipped");
    expect(storage.state.writes).toBe(0);
  });

  it("a failed deletion is reported, and the page stays deleted", async () => {
    const failures: unknown[] = [];
    const id = ids();
    const library = createLibrary<TestPage, TestBook, TestRecord>({
      store: { write: async () => [], keepPlace: async () => undefined, remove: async () => { throw new Error("blocked"); } },
      encode: async pg => pg, saved: () => {}, superseded: () => {}, failed: e => failures.push(e), changed: () => {},
    });
    const pg = { id: id.page(0), bookId: id.book, text: "" };
    await library.remove(pg);
    expect(failures).toHaveLength(1);
    expect(library.isRemoved(pg)).toBe(true);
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

  it("a book record saved later has its own place", async () => {
    const { library, storage, first, second, book } = await storedPages();
    storage.state.failing = true;
    await library.keepPlace(book.id, { pageId: second.id, updated: 5 }).catch(() => {});
    storage.state.failing = false;
    await library.saveBook({ ...book, lastPage: 0 });
    await library.save(first);
    expect((await storedBook(book.id))?.lastPage).toBe(0);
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

  const restarted = { text: "", recognition: "again", checked: undefined };

  it("recognition starts again only once that is stored, after the page's own earlier changes", async () => {
    const { library, storage, first } = await storedPages();
    first.checked = true;
    storage.hold();
    const edit = library.save(first);
    const restart = library.restart(first, restarted, always);
    await settle();
    expect(first).toMatchObject({ text: "first", checked: true });
    storage.release();
    expect([await edit, await restart]).toEqual(["saved", "saved"]);
    expect(first).toMatchObject(restarted);
    expect(await storedPage(first.id)).toEqual(first);
  });

  it("recognition does not start again on a page that is newer or deleted elsewhere", async () => {
    const { library, superseded, first, second } = await storedPages();
    const newer = await elsewhere(first);
    await DB.del("pages", second.id);
    expect([await library.restart(first, restarted, always), await library.restart(second, restarted, always)]).toEqual(["superseded", "superseded"]);
    expect(superseded).toEqual([[first, newer], [second, null]]);
    expect([first.text, second.text, await storedPage(first.id), await storedPage(second.id)]).toEqual(["first", "second", newer, undefined]);
  });

  it("a restart that cannot be stored changes nothing, and is not tried again later", async () => {
    const { library, storage, failures, first, second } = await storedPages();
    storage.state.failing = true;
    expect(await library.restart(first, restarted, always)).toBe("unsaved");
    expect([first.text, library.hasUnsaved(), failures.length]).toEqual(["first", false, 1]);
    second.text = "Edited";
    await library.save(second);
    expect(await library.restart(first, restarted, always), "while another change waits").toBe("unsaved");
    storage.state.failing = false;
    await library.retry(first.bookId);
    expect([(await storedPage(first.id))?.text, (await storedPage(second.id))?.text]).toEqual(["first", "Edited"]);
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

  it("a restart given up while it was being stored leaves the page stored as it is here", async () => {
    const { library, storage, first } = await storedPages();
    let wanted = true;
    storage.hold();
    const restart = library.restart(first, restarted, () => wanted);
    await settle();
    wanted = false;
    storage.release();
    expect(await restart).toBe("skipped");
    expect(await storedPage(first.id)).toEqual(first);
    expect(first).toMatchObject({ text: "first" });
  });

  it("a restart gives way to a change made here while it was being stored, and to a deletion", async () => {
    const { library, storage, first, second, book } = await storedPages();
    let version = 1;
    storage.hold();
    const restart = library.restart(first, restarted, () => version === 1);
    await settle();
    version++; first.text = "Corrected";
    const edit = library.save(first);
    storage.release();
    expect([await restart, await edit]).toEqual(["skipped", "saved"]);
    expect(first.recognition).toBeUndefined();
    expect(await storedPage(first.id)).toEqual(first);
    expect(await library.restart(first, restarted, () => false)).toBe("skipped");
    await library.remove(second);
    expect(await library.restart(second, restarted, always)).toBe("skipped");
    const removing = library.removeBook(book, [first]);
    expect(await library.restart(first, restarted, always)).toBe("skipped");
    await removing;
    expect(await storedPage(first.id)).toBeUndefined();
  });
});
