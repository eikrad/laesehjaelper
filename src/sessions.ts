// Sessions: one loaded copy of a book in this tab, at one revision, and everything the tab still has to do
// for it (#285).
//
// A change is captured when it is asked for and stored after everything asked for before it. What fails or
// cannot be stored yet waits, and goes along with the next change as one (`compose`). A check, and a page
// replaced by whole-book recognition, never wait: they count only once they are stored (`commit`).
//
// The first tab that stores a change to the content wins. A session that finds its book changed or deleted
// stops for good: it stores nothing any more, and its refusal keeps the typed text until the adult has loaded
// the newest version. Loading starts a new session; nothing of the old one gets into it.

import {
  action, type Action, type BookRow, compose, inputsOf, isContent, isEmpty, nothing, type PageChange, PICTURES, type Place, project, RESULT, type Row, same, type Stored, type Unchecked,
} from "./bookchange";
import type * as storage from "./bookstorage";
import { revisionOf } from "./db";
import type { DeletedMark } from "./page-undo";
import { createDrafts, type Drafts, type Input } from "./typed";

/** "unsaved": (some of) it waits for a later try. "refused": the book was changed or deleted in another tab. */
export type Saved = "saved" | "unsaved" | "refused";

/** A book as this tab shows it: what is stored, and over it everything the session still has to do. */
export interface View {
  book: BookRow;
  /** Its pages, also a deleted one that can still be brought back. A picture that is not stored yet is the one that was given. */
  rows: Map<string, Row>;
  /** The pages of the book in their order. */
  list: string[];
}
/** What a stopped session leaves behind. */
export interface Refusal {
  readonly bookId: string;
  readonly reason: "changed" | "deleted";
  /** The book as this tab knew it last, for the shelf. */
  readonly book?: BookRow;
  readonly texts: readonly Input[];
  /** Whether changes were refused, which have to be made again. */
  readonly work: boolean;
}
export type Opened =
  | { state: "open"; session: Session; view: View }
  | { state: "refused"; refusal: Refusal }
  | { state: "missing" }
  /** The adult has gone elsewhere meanwhile: nothing has changed. */
  | { state: "overtaken" };

export interface SessionDeps {
  store: Pick<typeof storage, "read" | "revision" | "write" | "purge" | "removeBook">;
  /** Make a file of a picture that is not one yet. Null or an error: not now. */
  encode(picture: object, field: string): Promise<Blob | null>;
  uid(): string;
  now(): number;
  /** The device could not store something. */
  failed(error: unknown): void;
  /**
   * What recognition made of a page came too late: another tab has stored `row` for the same recognition.
   * Not told while a change made here since may still be stored: that one keeps the text it was made on.
   */
  newer(bookId: string, row: Row): void;
  /** These pages wait because a file of their photo, or of the page cut out of it, cannot be made now. */
  notReady(bookId: string, ids: readonly string[]): void;
  /** What a book still has to do has changed. */
  changed(bookId: string): void;
  /** One of the four above has thrown. That changes neither the work nor its answer. */
  notTold(error: unknown): void;
}

export interface Session {
  readonly bookId: string;
  /** The stored revision this session goes by; undefined for a book the device has never had. */
  readonly revision: string | undefined;
  /** Typed text that is not stored, submitted or not. */
  readonly drafts: Drafts;
  /**
   * Store a change. Name every picture a page has, not only new ones: the session leaves out what the device
   * has already. Only so can it tell a text made on this tab's own background from one made on the stored one.
   */
  save(a: Action<Unchecked>): Promise<Saved>;
  /** Store a check or a replaced page now or not at all, if `current` still says so right before. */
  commit(id: string, change: PageChange, current?: () => boolean): Promise<Saved | "skipped">;
  /** Try again to store what waits. */
  retry(): Promise<Saved>;
  /** Somebody has turned to this page: the book opens there next. */
  choose(pageId: string): Promise<void>;
  /** The Undo of this deletion is over. The page is hidden at once and removed after everything asked for before. */
  end(id: string, mark: DeletedMark): Promise<Saved>;
  /** Delete the book. Rejects if the device refuses: then everything stays as it was. */
  remove(): Promise<"stored" | "gone" | "changed">;
  /** Long work of an adult that is no change yet, such as whole-book recognition, until the returned function is called. */
  begin(): () => void;
  /** Whether something of the book, or of this page, waits because it could not be stored. */
  isUnsaved(pageId?: string): boolean;
  /**
   * Asked before new work of an adult, which could not be stored if another tab was first: then the session ends
   * here, if that is still `wanted`. Without anything to lose, what it leaves behind is only returned, not kept.
   * This saves the adult the work; what is stored is decided when it is stored. Rejects if the device cannot be read.
   */
  overtaken(wanted?: () => boolean): Promise<Refusal | undefined>;
  /** Whether trying again has anything to do: what waits, or a page choice the device refused. */
  waits(): boolean;
  /** What is on its way to the device: a check among it, only other work, or none. */
  saving(): "check" | "other" | null;
}
export interface ShelfBook { book: BookRow; state?: "unsaved" | "refused" }
export interface Sessions {
  /** A session for a new book. */
  create(bookId: string): Session;
  /**
   * Read a book and open it, with what this tab still has to do. `load`: the newest version, in place of a refused
   * one, whose refusal stays until it is dismissed: showing what was read can still fail. Rejects if the device
   * cannot be read, except for a new book, which is whole in memory.
   */
  open(bookId: string, how?: { load?: boolean; current?: () => boolean }): Promise<Opened>;
  /** The stored books as this tab will leave them, and those only this tab still has something of. */
  shelf(stored: readonly BookRow[]): Promise<ShelfBook[]>;
  refusal(bookId: string): Refusal | undefined;
  /** End this refusal, and no later one of its book. One with text ends only once the newest version is on screen, so that the text can be copied until then. */
  dismiss(refusal: Refusal): void;
  /** Whether something would be lost with this tab. */
  atRisk(): boolean;
  /** The file the device gets, or has, of a picture: made once, also for others than the device. Null if it cannot be made now. */
  file(picture: object, field: string): Promise<Blob | null>;
}

/** Work asked for and not settled: a change, the page a check or a replacement is for, or deleting the book. */
interface Work {
  action?: Action; page?: string; check?: boolean;
  /** The book is to be deleted. */
  removal?: boolean;
  /** Since it was asked for, the page has been checked or replaced: it was made on a text that no longer counts. */
  outdated?: boolean;
}
/** What the registry below needs of a session. */
interface Owner extends Session {
  atWork(): boolean;
  /** A check, a replacement or the book's deletion that is being stored right now. It is in no view, so opening the book waits for it. */
  committing(): Promise<unknown> | undefined;
  /** Null: something that waits cannot be done to the stored book any more. */
  view(got: Stored, shown: boolean): View | null;
  /** The book as it is stored. What it says about pages whose cleaning up failed is taken in at once. */
  read(): Promise<Stored>;
  shelf(): Promise<ShelfBook | undefined>;
  /** The device has another version, or none. Nothing is returned if nothing an adult made is lost by that. */
  outrun(how: Refusal["reason"]): Refusal | undefined;
}

const isPicture = (field: string) => (PICTURES as readonly string[]).includes(field);
/** A copy whose nested values can change without changing this one. Pictures stay the same objects. */
const copyRow = (r: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, isPicture(k) ? v : structuredClone(v)])) as Row;
/**
 * What was asked for, as it was at that moment: the caller may go on changing what it handed over. Pictures
 * and typed texts stay the same objects, since they are told apart by identity.
 */
const captured = (a: Action): Action => {
  const each = <V>(m: ReadonlyMap<string, V>, copy: (v: V) => V) => new Map([...m].map(([k, v]) => [k, copy(v)]));
  const inputs = (part: { inputs?: readonly Input[] }) => (part.inputs ? { inputs: [...part.inputs] } : {});
  return {
    ...(a.list ? { list: [...a.list] } : {}), covers: new Map(a.covers), marks: structuredClone(a.marks),
    details: each(a.details, d => ({ ...d, value: structuredClone(d.value), ...inputs(d) })),
    pages: each(a.pages, p => ({ ...p, data: structuredClone(p.data), pictures: { ...p.pictures }, ...inputs(p) })),
  };
};
/** A change without anything of a page that is gone. What was chosen on it for the whole book stays. */
const withoutPage = (a: Action, id: string): Action => {
  const others = <V>(m: ReadonlyMap<string, V>) => new Map([...m].filter(([k]) => k !== id));
  return { ...a, pages: others(a.pages), marks: others(a.marks), covers: others(a.covers), details: new Map([...a.details].map(([k, d]) => [k, d.page === id ? { ...d, page: undefined } : d])) };
};

/** Whether something asked for is among what waits. */
const overlap = (asked: Action, left: Action) => (!!asked.list && !!left.list)
  || (["details", "covers", "pages", "marks"] as const).some(part => [...asked[part].keys()].some(k => left[part].has(k)));

/**
 * Which picture objects of this tab are the pictures the device has. Of a page that waits for its text, that is never
 * known of what the text brings with it: another tab can finish the page unnoticed, since a result is no change of the book.
 */
function devicePictures() {
  const known = new Map<string, WeakSet<object>>(), key = (id: string, field: string) => `${id} ${field}`;
  const certain = (row: Row, field: string) => row.status === "done" || !RESULT.has(field);
  return {
    has: (id: string, field: string, picture: object | null) => !!picture && !!known.get(key(id, field))?.has(picture),
    /** Reading gives new objects for the same pictures. */
    read(row: Row) {
      for (const field of PICTURES) {
        const picture = row[field], k = key(row.id, field);
        if (picture && certain(row, field)) known.set(k, (known.get(k) ?? new WeakSet()).add(picture as object));
      }
    },
    /** `row` has been stored, with these files made of the pictures that were `given`. What it has now is one of them and no earlier one. */
    wrote(row: Row, files: PageChange["pictures"] = {}, given: PageChange["pictures"] = {}) {
      for (const field of PICTURES) {
        const mine = field in files && (row[field] ?? null) === files[field] ? given[field] : undefined;
        if (!certain(row, field)) known.delete(key(row.id, field));
        else if (mine !== undefined) known.set(key(row.id, field), new WeakSet(mine ? [mine] : []));
      }
    },
  };
}

export function createSessions(deps: SessionDeps): Sessions {
  /** An error in showing something must neither stop work nor change its answer. */
  const told = <A extends unknown[]>(tell: (...args: A) => void) => (...args: A) => { try { tell(...args); } catch (e) { deps.notTold(e); } };
  const failed = told(deps.failed), newer = told(deps.newer), changed = told(deps.changed), notReady = told(deps.notReady);
  const { store } = deps, sessions = new Map<string, Owner>(), refusals = new Map<string, Refusal>();
  /** Files made so far. Only successes are remembered, so that trying again can help. */
  const files = new WeakMap<object, Blob>();
  /** Files being made, by the field they are for: whoever asks meanwhile waits for the same one. */
  const making = new WeakMap<object, Map<string, Promise<Blob | null>>>();
  async function fileOf(picture: object, field: string): Promise<Blob | null> {
    if (picture instanceof Blob) return picture;
    const made = files.get(picture);
    if (made) return made;
    const now = making.get(picture) ?? new Map<string, Promise<Blob | null>>();
    making.set(picture, now);
    const file = now.get(field) ?? makeFile(picture, field).finally(() => now.delete(field));
    now.set(field, file);
    return file;
  }
  async function makeFile(picture: object, field: string): Promise<Blob | null> {
    try {
      const file = await deps.encode(picture, field);
      if (file) files.set(picture, file);
      return file;
    } catch { return null; }
  }

  function start(bookId: string, opened?: Stored): Owner {
    let revision = revisionOf(opened?.book), book = opened?.book;
    let waiting: Action = nothing, choice: Place | undefined, running = 0;
    /** Set once the session does nothing any more. */
    let over: "changed" | "gone" | undefined;
    let committing: Promise<unknown> | undefined;
    let queue: Promise<unknown> = Promise.resolve(), choosing: Promise<unknown> = Promise.resolve();
    const drafts = createDrafts(), onItsWay = new Set<Work>(), pictures = devicePictures();
    /** Stored results that ours came too late for, until they are shown or replaced. */
    const late = new Map<string, { row: Row; told?: boolean }>();
    /** Pages the device has or had, so that none of them is ever created again. */
    const confirmed = new Set(opened?.rows.keys()), ended = new Set<string>();
    /** Pages found to be gone for good, and those of which that is unknown because cleaning up failed, with their marks. */
    const gone = new Set<string>(), unknown = new Map<string, DeletedMark>();
    const isNew = (id: string) => !confirmed.has(id);
    const openedIds = (book?.pageIds?.length ? book.pageIds : [...confirmed]).filter(id => confirmed.has(id) && !opened?.rows.get(id)?.deleted);

    /** What waits from now on. A page can have been found to be gone while something of it was being stored. */
    const wait = (a: Action) => { waiting = [...gone].reduce(withoutPage, a); };
    function dropPage(id: string) { gone.add(id); wait(waiting); drafts.dropPage(id); }
    async function read(): Promise<Stored> {
      const asked = [...unknown];   // A page can have been brought back since an earlier read.
      const got = await store.read(bookId);
      for (const [id, mark] of asked) {
        const row = got.rows.get(id);
        // Else another tab has brought it back: what this one still has of it is refused, not dropped.
        if (unknown.delete(id) && (!row || same(row.deleted, mark))) { dropPage(id); changed(bookId); }
      }
      return got;
    }

    /** Run after everything already asked for this book. `work` is held until it has settled. */
    function queued<T>(work: Work | null, job: () => Promise<T>): Promise<T> {
      if (work) onItsWay.add(work);
      const next = queue.then(() => (unknown.size ? read().then(job, job) : job()));
      queue = next.catch(() => {});
      if (work) changed(bookId);
      return next.finally(() => { if (work) onItsWay.delete(work); tellLate(); changed(bookId); });
    }
    function tellLate() {
      for (const [id, l] of late) {
        if (l.told || waiting.pages.has(id) || [...onItsWay].some(w => w.page === id || w.action?.pages.has(id))) continue;
        l.told = true;
        newer(bookId, l.row);
      }
    }
    function release(how: "changed" | "gone") {
      over = how; waiting = nothing; choice = undefined; onItsWay.clear(); late.clear();
      if (sessions.get(bookId) === owner) sessions.delete(bookId);
    }
    /** Whether changes of an adult are not settled: only results of recognition are none. */
    const isWorking = () => isContent(waiting) || [...onItsWay].some(w => !w.action || isContent(w.action));
    const atWork = () => isWorking() || drafts.all().length > 0 || running > 0;
    /** Another tab was first. What cannot be stored any more is recorded before it is let go. */
    function outrun(how: Refusal["reason"]): Refusal | undefined {
      // A page is recognised again, a place was chosen again elsewhere, and a book to be deleted here is gone.
      const lost = atWork() && !(how === "deleted" && [...onItsWay].some(w => w.removal));
      const refusal: Refusal | undefined = lost ? { bookId, reason: how, book, texts: drafts.all(), work: isWorking() } : undefined;
      if (refusal) refusals.set(bookId, refusal);
      release(how === "deleted" ? "gone" : "changed");
      changed(bookId);
      return refusal;
    }

    /** The files of a page's pictures that the device does not have yet, or null if one cannot be made now. */
    async function filesFor(id: string, given: PageChange["pictures"]): Promise<Record<string, Blob | null> | null> {
      const ready: Record<string, Blob | null> = {};
      let complete = true;
      for (const [field, picture] of Object.entries(given ?? {})) {
        if (pictures.has(id, field, picture)) continue;
        ready[field] = picture && await fileOf(picture, field);
        if (picture && !ready[field]) complete = false;
      }
      return complete ? ready : null;
    }
    async function withFiles(a: Action) {
      const pages = new Map(a.pages), unready = new Set<string>();
      for (const [id, p] of a.pages) {
        const made = await filesFor(id, p.pictures), fill = p.fill && await filesFor(id, p.fill.pictures);
        if (made) pages.set(id, { ...p, pictures: made, ...(p.fill ? { fill: { ...p.fill, pictures: fill ?? {} } } : {}) }); else unready.add(id);
      }
      return { ready: { ...a, pages }, unready };
    }

    /** Store a change together with what waits. `only`: a check or replacement, which never waits itself. */
    async function run(work: Work | null, made: Action, only?: { page: string; current(): boolean }): Promise<Saved | "skipped"> {
      if (over) return "refused";
      const earlier = waiting, all = compose(earlier, made), { ready, unready } = await withFiles(all);
      await choosing;
      if (over) return "refused";
      if (only && (work?.outdated || !only.current())) return "skipped";
      // It would only hold back what belongs to its page, and give up in the end.
      if (only && unready.has(only.page)) return "unsaved";
      // One that is still being stored has its own transaction.
      const place = choice?.seen === undefined ? undefined : choice;
      // Trying again asks for everything that waits.
      const asked = made === nothing ? all : made;
      let r: storage.Written;
      try {
        const writing = store.write(ready, { bookId, known: revision, next: deps.uid(), isNew, unready, place, openedIds, updated: deps.now() });
        if (only) committing = writing.catch(() => {});
        r = await writing;
      } catch (e) {
        if (over) return "refused";
        if (!only) wait(all);
        failed(e);
        return only || overlap(asked, waiting) ? "unsaved" : "saved";   // A page choice that failed is no change that waits.
      } finally { committing = undefined; }
      if (over) return "refused";
      if (r.outcome !== "stored") {
        // Perhaps only because of a page that has been found to be gone meanwhile.
        if (waiting !== earlier) return run(work, made, only);
        outrun(r.outcome);
        return "refused";
      }

      revision = r.revision ?? revision;
      book = r.book ?? book;
      if (place && r.placed !== "no" && choice === place) choice = undefined;
      for (const row of r.put) {
        confirmed.add(row.id);
        if (ready.pages.has(row.id)) late.delete(row.id);
        pictures.wrote(row, ready.pages.get(row.id)?.pictures, all.pages.get(row.id)?.pictures);
      }
      const { left } = r, waits = new Set(inputsOf(left));
      drafts.settle(inputsOf(all).filter(i => !waits.has(i)));
      for (const [id, m] of all.marks) if (m.to === "gone" && !left.marks.has(id)) drafts.dropPage(id);
      // A commit does not wait for better times, whatever else does.
      wait(only && left.pages.has(only.page) ? earlier : left);
      const blocked = [...unready].filter(id => waiting.pages.has(id));   // Not a late result that found its page changed.
      if (blocked.length) notReady(bookId, blocked);
      if (only) {
        // The session knows this at once; whoever asks `current` may not have seen the answer yet.
        for (const w of onItsWay) if (w.page === only.page && !(w.check && work?.check)) w.outdated = true;
      }
      for (const row of r.newer) { pictures.read(row); late.set(row.id, { row }); }
      return overlap(asked, left) ? "unsaved" : "saved";
    }
    const storeAll = (work: Work | null, made: Action) => run(work, made) as Promise<Saved>;   // Only a commit can be skipped.

    /** `shown`: it is what the screen shows from now on. */
    function view(got: Stored, shown: boolean): View | null {
      const all = [...onItsWay].reduce<Action>((a, w) => (w.action ? compose(a, w.action) : a), waiting);
      const r = project(got, all, { bookId, known: revision, next: revision ?? "", isNew, openedIds, view: true, updated: deps.now(), place: choice && { ...choice, always: choice.seen === undefined } });
      if (r.outcome !== "stored") return null;
      for (const row of got.rows.values()) pictures.read(row);
      // Where the screen shows the other tab's result from now on, a check of ours is over.
      for (const id of !shown ? [] : [...late.keys(), ...r.newer.map(row => row.id)]) {
        if (all.pages.has(id) && !all.pages.get(id)!.result) continue;
        late.delete(id);
        for (const w of onItsWay) if (w.page === id) w.outdated = true;
      }
      return {
        book: structuredClone(r.book ?? { id: bookId }), list: r.list,
        rows: new Map([...r.rows].filter(([id]) => !ended.has(id)).map(([id, row]) => [id, copyRow(row)])),
      };
    }

    const owner: Owner = {
      bookId, drafts,
      get revision() { return revision; },
      save(a) {
        if (over) return Promise.resolve("refused");
        let made: Action = captured(a);
        for (const id of ended) made = withoutPage(made, id);
        const work = { action: made };
        return queued(work, () => storeAll(work, made));
      },
      commit(id, change, current = () => true) {
        if (over) return Promise.resolve("refused");
        if (ended.has(id)) return Promise.resolve("skipped");
        const work = { page: id, check: change.check }, made = captured(action({ pages: new Map([[id, change]]) }));
        return queued(work, () => run(work, made, { page: id, current }));
      },
      retry: () => queued(null, () => (isEmpty(waiting) && !choice && !over ? Promise.resolve("saved" as const) : storeAll(null, nothing))),
      choose(pageId) {
        if (over) return Promise.resolve();
        const mine: Place = { pageId, id: deps.uid() };
        choice = mine;
        // At once and not in the queue: it must not wait for a photo, and a later choice replaces it.
        const chosen = store.write(nothing, { bookId, known: revision, next: "", isNew, place: { ...mine, always: true }, openedIds, updated: deps.now() })
          .then(r => (r.outcome === "stored" && r.placed !== "yes" ? r.seen : undefined), e => { failed(e); return (e as storage.NotStored).seen; })
          .then(seen => {
            // Stored, or without any sign of whether someone chooses later: nothing waits.
            if (seen === undefined) { if (choice === mine) choice = undefined; } else mine.seen = seen;
          });
        choosing = chosen;
        return chosen;
      },
      end(id, mark) {
        ended.add(id);
        const removal = captured(action({ marks: new Map([[id, { from: mark, to: "gone" }]]) })), from = removal.marks.get(id)!.from!;
        return queued(null, async () => {
          if (over) return "refused";
          const asked = waiting.marks.get(id);
          // Its deletion has not been stored yet: then the page goes together with everything else of it.
          if (asked && same(asked.to, from)) return storeAll(null, removal);
          try {
            // Else another tab has brought it back: what this one still has of the page is refused, not dropped.
            if (await store.purge(bookId, id, from)) dropPage(id);
          } catch (e) {
            // The next session finds the mark and removes the page. Whether it is still there, only reading can tell.
            failed(e);
            unknown.set(id, from);
            await read().catch(() => {});   // It stays unknown until the book can be read.
          }
          return "saved";
        });
      },
      remove: () => queued({ removal: true }, async () => {
        if (over) return over;
        const removing = store.removeBook(bookId, revision);
        committing = removing.catch(() => {});
        const answer = await removing.finally(() => { committing = undefined; });
        if (over) return over;
        if (answer === "changed") outrun("changed"); else release("gone");
        return answer;
      }),
      begin() {
        let done = false;
        running++;
        return () => { if (!done) { done = true; running--; } };
      },
      isUnsaved: id => (id === undefined ? !isEmpty(waiting) : waiting.pages.has(id) || waiting.marks.has(id)),
      waits: () => !isEmpty(waiting) || choice?.seen !== undefined,
      async overtaken(wanted = () => true) {
        let asked: string | undefined, stored: string | undefined;
        // Once more if a save of this tab has finished meanwhile: that is no other tab's change.
        do {
          if (over || revision === undefined) return refusals.get(bookId);
          asked = revision; stored = await store.revision(bookId);
        } while (over || revision !== asked);
        if (stored === revision || !wanted()) return undefined;
        const reason = stored === undefined ? "deleted" : "changed", known = book;
        return outrun(reason) ?? { bookId, reason, book: known, texts: [], work: false };
      },
      saving: () => (!onItsWay.size ? null : [...onItsWay].some(w => w.check) ? "check" : "other"),
      committing: () => committing,
      atWork, view, read, outrun,
      async shelf() {
        if (isEmpty(waiting) && !onItsWay.size && !choice && !drafts.all().length) return undefined;
        const got = await read().catch((): Stored | null => (revision === undefined ? { rows: new Map() } : null));
        const sent = new Set([...onItsWay].flatMap(w => (w.action ? inputsOf(w.action) : [])));
        const state = !isEmpty(waiting) || drafts.all().some(i => !sent.has(i)) ? "unsaved" as const : undefined;
        const shown = got && revisionOf(got.book) === revision ? view(got, false) : null;
        if (shown && !shown.list.length) return undefined;   // A new book is one only with its first page.
        // Deleted elsewhere: there is something of it here only if an adult's work is.
        const known = shown?.book ?? got?.book ?? (got && !atWork() ? undefined : book);
        return known && { book: known, ...(state ? { state } : {}) };
      },
    };
    sessions.set(bookId, owner);
    return owner;
  }

  return {
    create: bookId => start(bookId),
    async open(bookId, { load = false, current = () => true } = {}) {
      const refused = (refusal: Refusal) => ({ state: "refused", refusal }) as const;
      const before = refusals.get(bookId);
      if (before && !load) return refused(before);
      let owner: Owner | undefined, revision: string | undefined, got: Stored, committing: Promise<unknown> | undefined;
      // Once more if a save of this tab has finished meanwhile: that is no other tab's change.
      do {
        owner = sessions.get(bookId); revision = owner?.revision;
        got = await (owner ?? store).read(bookId).catch(e => {
          const here = sessions.get(bookId);
          if (here && here.revision === undefined) return { rows: new Map() };
          throw e;
        });
        committing = owner?.committing();
        if (committing) await committing;   // Else at once: none may begin before the view is made.
      } while (committing || sessions.get(bookId) !== owner || owner?.revision !== revision);
      if (!current()) return { state: "overtaken" };
      const since = refusals.get(bookId);
      if (since && !load) return refused(since);
      if (owner && revision !== revisionOf(got.book)) {
        const refusal = owner.outrun(got.book ? "changed" : "deleted");
        if (refusal) return refused(refusal);
        owner = undefined;
      }
      if (!owner && !got.book) {
        if (!since) return { state: "missing" };
        const gone: Refusal = { ...since, reason: "deleted" };
        refusals.set(bookId, gone);
        return refused(gone);
      }
      owner ??= start(bookId, got);
      const view = owner.view(got, true);
      if (!view) return refused(owner.outrun("changed")!);   // Only an adult's change can be impossible.
      if (!got.book && !view.list.length) return { state: "missing" };
      return { state: "open", session: owner, view };
    },
    async shelf(stored) {
      const shown = new Map<string, ShelfBook>(stored.map(book => [book.id, { book }]));
      for (const r of refusals.values()) {
        const book = shown.get(r.bookId)?.book ?? r.book;
        if (book) shown.set(r.bookId, { book, state: "refused" });
      }
      for (const owner of [...sessions.values()]) {
        const mine = await owner.shelf();
        if (mine) shown.set(owner.bookId, mine);
      }
      return [...shown.values()];
    },
    refusal: bookId => refusals.get(bookId),
    dismiss: refusal => { if (refusals.get(refusal.bookId) === refusal) refusals.delete(refusal.bookId); },
    file: fileOf,
    atRisk: () => [...sessions.values()].some(s => s.atWork()) || [...refusals.values()].some(r => r.texts.length > 0),
  };
}
