// Two tabs do random things to one book on a device that fails now and then (src/sessions.ts). The seeds are fixed.
// `RANDOM_TESTS=20 RANDOM_FROM=100000 npx vitest run sessions.random` tries more and other ones.
import { device, type Fault, failing } from "./storage-faults";
import { expect, it } from "vitest";
import { type Action, action, type Applied, type BookRow, type MarkChange, type Row, type Unchecked } from "../../src/bookchange";
import * as storage from "../../src/bookstorage";
import type { DeletedMark } from "../../src/page-undo";
import { createSessions, type Opened, type Saved, type Session, type Sessions } from "../../src/sessions";
import type { Input } from "../../src/typed";
import { effort, random, start } from "./random";

const tick = () => new Promise(r => setImmediate(r));
const seen = new Map<string, number>(), count = (what: string) => { seen.set(what, (seen.get(what) ?? 0) + 1); };
/** What a picture shows: the name of a canvas, kept as the type of its file. */
const drawn = (p: unknown) => (p instanceof Blob ? p.type : p ? (p as { drawn: string }).drawn : null);

// Told here once more and not taken from the code that is tested.
const sameMark = (a?: DeletedMark | null, b?: DeletedMark | null) => a?.until === b?.until && a?.index === b?.index;
const byAdult = (a: Action) => !!a.list || a.details.size + a.covers.size + a.marks.size > 0 || [...a.pages.values()].some(p => !p.result);

/** A page on screen. `workW` names the result its text comes from, and its background must show the same. */
interface Page { id: string; data: { status: string; recognition: string; text: string; workW: string | null; question: string }; input: object; clean: object | null; checked: boolean; version: number; /** Not told, or told and not shown, that the device has another result. */ other: boolean }
interface Commit { tab: Tab; action?: Action; result?: Applied; removed?: string; bookGone?: boolean }

class Tab {
  sessions: Sessions;
  session?: Session;
  title = ""; lang = "";
  pages: Page[] = [];
  undo?: { page: Page; at: number; mark: DeletedMark };
  broken = false; slow = false;
  /** Pages of this tab's stored deletions that were removed, or were still marked by it when removing them failed. */
  cleaned = new Set<string>();
  /** Pages whose Undo is over in this tab. The device may never have had them: then nothing has to be removed. */
  ended = new Set<string>();
  /** Those that could not be removed, with the marks. */
  uncleaned = new Map<string, DeletedMark>();
  /** Texts of refusals whose newest version was really loaded in their place, or of a book this tab wanted deleted and that is gone. */
  givenUp = new Set<Input>();
  typed: { session: Session; input: Input; sent: boolean; recognition?: string }[] = [];
  constructor(readonly name: string, readonly run: Run) {
    const { below } = run.random;
    const log = <A extends unknown[], T>(job: (...args: A) => Promise<T>, commit: (answer: T, ...args: A) => Commit | null) =>
      async (...args: A) => { const answer = await job(...args), made = commit(answer, ...args); if (made) run.committed(made); return answer; };
    this.sessions = createSessions({
      store: {
        read: storage.read, revision: storage.revision,
        write: log(storage.write, (r, a) => (r.outcome === "stored" ? { tab: this, action: a, result: r } : null)),
        purge: async (book, id, mark) => {
          // Rarely called, so it fails more often than the rest, as does looking at the book right after.
          if (!below(3)) run.failNext = { count: 1 + below(3), fault: below(2) ? "unreachable" : "early abort" };
          const done = await storage.purge(book, id, mark).catch(e => {
            this.uncleaned.set(id, mark);
            if (run.isDeleted(id, mark)) this.cleaned.add(id); else count("brought back, cleaning up failed");
            throw e;
          });
          if (done) { this.cleaned.add(id); run.committed({ tab: this, removed: id }); } else count("page brought back elsewhere");
          return done;
        },
        removeBook: log(storage.removeBook, answer => (answer === "stored" ? { tab: this, bookGone: true } : null)),
      },
      encode: async picture => {
        const broken = this.broken;
        for (let i = this.slow ? below(12) : 0; i > 0; i--) await tick();
        if (broken && below(2)) throw new Error("Out of memory");
        return broken ? null : new Blob([], { type: drawn(picture)! });
      },
      uid: run.uid, now: () => ++run.clock, failed: () => {}, changed: () => {}, notReady: (_, ids) => { count("photo not ready"); for (const id of ids) if (!this.session?.isUnsaved(id)) run.error ??= new Error(`${id} does not wait for its photo`); }, notTold: e => { throw e; },
      newer: (_id, row) => {
        const page = this.all().find(p => p.id === row.id);
        if (!page) return;
        // A reader is not always interrupted.
        if (below(2)) { Object.assign(page, this.shown(row), { version: page.version + 1 }); count("result adopted"); } else { page.other = true; count("result kept on screen"); }
      },
    });
  }
  shown(row: Row): Page {
    const { status, recognition, text, workW, question } = row as unknown as Page["data"];
    return { id: row.id, data: { status, recognition, text: text ?? "", workW: workW ?? null, question: question ?? "" }, input: row.inputBlob as object, clean: (row.cleanBlob as object) ?? null, checked: !!row.checked, version: 0, other: false };
  }
  change(page: Page, more: Partial<Unchecked> = {}): Map<string, Unchecked> {
    return new Map([[page.id, { data: page.data, ...more, pictures: { inputBlob: page.input, cleanBlob: page.clean } }]]);
  }
  type(field: Input["field"], text: string, page?: string): Input {
    const input = this.session!.drafts.type(field, text, page);
    this.typed.push({ session: this.session!, input, sent: false, recognition: this.pages.find(p => p.id === page)?.data.recognition });
    return input;
  }
  /** Also the page an Undo would bring back. */
  all() { return [...this.pages, ...(this.undo ? [this.undo.page] : [])]; }
  close() { this.session = undefined; this.pages = []; this.undo = undefined; }
  show(opened: Opened) {
    const before = this.session, pages = this.pages, undo = this.undo, title = this.title, lang = this.lang;
    this.close();
    if (opened.state !== "open") return;
    const { session, view } = opened;
    this.session = session; this.title = String(view.book.title); this.lang = String(view.book.lang);
    this.pages = view.list.map(id => this.shown(view.rows.get(id)!));
    if (session === before) {
      count("opened again");
      expect([this.title, this.lang, this.pages.map(p => p.id)], "a book opens again as it was left").toEqual([title, lang, pages.map(p => p.id)]);
      for (const [i, p] of pages.entries()) {
        const now = Object.assign(this.pages[i], { version: p.version }), stored = this.run.rows.get(p.id);
        // Its own result is still on its way, but another tab's is there already.
        if (stored?.status === "done" && stored.recognition === p.data.recognition && stored.workW !== p.data.workW && now.data.workW === stored.workW) { count("other result on opening"); continue; }
        if (!p.other && p.data.status === "done") expect([now.data, drawn(now.input), drawn(now.clean)], "a page is shown again as it was left").toEqual([p.data, drawn(p.input), drawn(p.clean)]);
      }
      this.undo = undo;
    } else {
      const marked = [...view.rows.values()].find(r => r.deleted);
      if (marked) { count("Undo after opening"); this.undo = { page: this.shown(marked), at: 0, mark: marked.deleted! }; }
    }
  }
}

class Run {
  random; clock = 0; id: string; tabs: [Tab, Tab]; trace: string[] = []; commits: Commit[] = []; jobs: Promise<unknown>[] = []; error?: unknown;
  /** The device as the commits so far have left it. */
  book?: BookRow; rows = new Map<string, Row>();
  /** So many of the next transactions fail like this, whatever else the device does. */
  failNext: { count: number; fault: Fault } = { count: 0, fault: null };
  /** Results that were given up: replacements that were not stored. */
  dropped = new Set<string>();
  constructor(readonly seed: number) { this.random = random(seed); this.id = `random ${seed}`; this.tabs = [new Tab("A", this), new Tab("B", this)]; }
  uid = () => `u${++this.clock}`;
  say(what: string) { this.trace.push(what); }

  /** Every commit is checked against what was stored before it. */
  committed(c: Commit) {
    try { this.check(c); } catch (e) { this.error ??= e; this.say(`BROKEN by ${c.tab.name}`); }
    this.commits.push(c);
  }
  check({ action: a, result: r, removed, bookGone }: Commit) {
    if (bookGone) { this.book = undefined; this.rows.clear(); return; }
    if (removed) { const row = this.rows.get(removed); if (row) { count("purged"); expect(row.deleted).toBeDefined(); this.rows.delete(removed); } return; }
    const before = this.rows, after = new Map(before), was = this.book;
    for (const id of r!.remove) after.delete(id);
    for (const row of r!.put) after.set(row.id, row);
    for (const row of r!.put) {
      const old = before.get(row.id), change = a!.pages.get(row.id);
      expect(row.workW ?? null, "text and background come from one result").toBe(drawn(row.cleanBlob));
      expect(this.dropped.has(String(row.workW)), "what was given up is never stored").toBe(false);
      if (row.checked && !(old?.checked && old.recognition === row.recognition)) { count("checked"); expect([change?.check, change?.data.text]).toEqual([true, row.text]); }
      if (!r!.revision) { count("filled"); expect([old?.status, row.status, sameMark(old?.deleted, row.deleted)], "without a new revision only a result").toEqual(["wait", "done", true]); }
    }
    if (r!.revision) { count("content"); expect(byAdult(a!), "only an adult's change makes a new revision").toBe(true); } else expect(r!.remove).toEqual([]);
    this.rows = after; this.book = r!.book ?? was;
    if (this.book) {
      const live = [...after.values()].filter(row => !row.deleted).map(row => row.id);
      expect([...this.book.pageIds!].sort(), "the list names the pages there are").toEqual(live.sort());
      expect(live.length).toBeGreaterThan(0);
      expect(this.book.pageIds![this.book.lastPage!]).toBeDefined();
      const cover = this.book.cover, shows = drawn(after.get(this.book.pageIds![0])!.inputBlob)!;
      // Whole-book recognition may crop the first page again and leaves the cover as it is, as before.
      if (cover && !shows.startsWith("crop")) { count("cover"); expect(cover, "the cover shows the first page").toBe(`cover ${shows}`); }
    }
  }
  /** Nothing is on its way: the device holds what the commits have made. */
  async settled() {
    await Promise.all(this.jobs);
    if (this.error) throw this.error;
    const { book, rows } = await failing(null, () => storage.read(this.id)), text = (all: ReadonlyMap<string, Row>) => [...all.values()].map(r => [r.id, r.text, r.status, drawn(r.inputBlob), r.deleted?.until, !!r.checked]).sort();
    expect([book, text(rows)]).toEqual([this.book, text(this.rows)]);
  }

  /** Do something in a tab without waiting for it. */
  act(tab: Tab, what: string, job: Promise<Saved | "skipped">, done?: (answer: Saved | "skipped") => void) {
    const session = tab.session!;
    this.say(`${tab.name} ${what}`);
    this.jobs.push(job.then(answer => {
      this.say(`  ${tab.name} ${what}: ${answer}`); count(`${what.split(" ")[0]} ${answer}`);
      done?.(answer);
      if (answer !== "refused") return;
      const foreign = this.commits.some(c => c.bookGone || (c.tab !== tab && (c.result?.revision || c.removed)));
      if (!foreign) this.error ??= new Error("A tab was refused because of itself");
      if (tab.session === session) tab.close();
    }).catch(e => { this.error ??= e; }));
  }

  step(tab: Tab) {
    const { below, once, pick } = this.random, session = tab.session!, list = () => tab.pages.map(p => p.id), at = below(tab.pages.length), page = tab.pages[at];
    const covers = () => new Map(tab.pages.slice(0, 1).map(p => [p.id, `cover ${drawn(p.input)}`])), n = ++this.clock;
    const save = (what: string, a: Partial<Action<Unchecked>>, then = () => {}) => this.act(tab, what, session.save(action(a)), answer => {
      if (answer !== "saved") return;
      for (const id of a.pages?.keys() ?? []) expect(session.isUnsaved(id), "what was asked for does not wait").toBe(false);
      for (const [id, m] of a.marks ?? []) expect(sameMark(this.rows.get(id)?.deleted, m.to as DeletedMark | null), "the deletion or its Undo is stored").toBe(true);
      if (a.list) { count("order stored"); expect(this.book!.pageIds, "in the order asked for").toEqual(a.list); }
      then();
    });
    /** The page as this tab has it now, on screen or to be brought back: the book may have been opened again meanwhile. */
    const here = () => (tab.session === session ? tab.all().find(p => p.id === page.id) : undefined);
    const touched = () => { page.version++; page.other = false; };
    const ended = (of = tab) => {
      const u = of.undo; if (!u || !of.session) return; of.undo = undefined;
      of.ended.add(u.page.id);
      this.act(of, `end ${u.page.id}`, of.session.end(u.page.id, u.mark));
    };
    const sent = (input: Input) => { tab.typed.find(t => t.input === input)!.sent = true; return [input]; };
    switch (pick(["title", "type only", "text", "text", "question", "recognise", "recognise", "recognise", "photo", "restart", "check", "check", "replace", "replace", "move", "add", "delete", "delete", "undo", "undo", "end", "turn", "language", "retry", "ask", "ask", "remove", "open", "open"])) {
      case "title": tab.title = once(3) ? "same" : `title ${n}`; save(`title ${tab.title}`, { details: new Map([["title", { value: tab.title, inputs: sent(tab.type("title", tab.title)) }]]) }); return;
      case "type only": if (once(3)) { tab.type("question", `unsent ${n}`, page.id); this.say(`${tab.name} types a question`); } return;
      case "text": touched(); page.data = { ...page.data, status: "done", text: `text ${n}` }; save(`edit ${page.id} text ${n}`, { pages: tab.change(page, { inputs: sent(tab.type("text", `text ${n}`, page.id)) }) }); return;
      case "question": if (page.data.status !== "done") return; touched(); page.data = { ...page.data, question: `question ${n}` }; save(`question ${page.id}`, { pages: tab.change(page, { inputs: sent(tab.type("question", `question ${n}`, page.id)) }) }); return;
      case "recognise": {
        const next = tab.pages.find(p => p.data.status === "wait"), work = `result ${n}`;
        if (!next) return;
        // Without a new background, what the page had before is its result.
        const kept = next.data.workW !== null && once(2);
        if (kept) { count("result kept"); next.data = { ...next.data, status: "done" }; } else { next.data = { ...next.data, status: "done", text: `recognised ${n}`, workW: work }; next.clean = { drawn: work }; }
        save(`result ${next.id} ${kept ? "as it was" : n}`, { pages: tab.change(next, { result: true }) }); return;
      }
      case "photo": case "restart": {
        touched(); page.checked = false;
        page.data = { ...page.data, status: "wait", recognition: `recognition ${n}` };
        const details = new Map<string, { value: string; page: string }>();
        if (once(2)) { tab.lang = `language ${n}`; details.set("lang", { value: tab.lang, page: page.id }); }
        const photo = once(2);
        // Only what was read of the same photo stays until there is something in its place.
        if (photo) { page.input = { drawn: `photo ${n}` }; page.clean = null; Object.assign(page.data, { text: "", workW: null }); }
        save(`restart ${page.id}${photo ? " with a photo" : ""}`, { pages: tab.change(page), details, ...(photo ? { covers: new Map([[page.id, `cover photo ${n}`]]) } : {}) }); return;
      }
      case "check": {
        if (page.data.status !== "done") return;
        const { recognition, workW } = page.data;
        // A correction made meanwhile keeps the check; the other tab's result of the same recognition does not.
        const current = () => here()?.data.recognition === recognition && here()!.data.workW === workW;
        this.act(tab, `check ${page.id} ${page.data.text}`, session.commit(page.id, { ...tab.change(page).get(page.id)!, check: true }, current), answer => { if (answer === "saved" && current()) here()!.checked = true; }); return;
      }
      case "replace": {
        // Whole-book recognition works on a draft; the page on screen changes only once that is stored.
        const { version, checked } = page, work = `result ${n}`, draft: Page = { ...page, clean: { drawn: work }, checked: false, data: { ...page.data, status: "done", text: `replaced ${n}`, workW: work, recognition: `recognition ${n}` } };
        const photo = once(3);
        if (photo) draft.input = { drawn: `crop ${n}` };
        const untouched = () => here()?.version === version && here()!.checked === checked, current = () => untouched() && tab.pages.includes(here()!);
        this.act(tab, `replace ${page.id} ${n}`, session.commit(page.id, tab.change(draft).get(page.id)!, current), answer => {
          const now = here();
          if (answer !== "saved") this.dropped.add(work);
          else if (now && untouched()) { Object.assign(now, draft, { version: now.version + 1, other: false }); count("replaced"); }
          else if (now) now.checked = false;   // Corrected meanwhile: that is stored over the replacement, whose text nobody has checked.
        }); return;
      }
      case "move": tab.pages.splice(below(tab.pages.length), 0, ...tab.pages.splice(at, 1)); save(`move ${list().join()}`, { list: list(), covers: covers() }); return;
      case "add": {
        const added: Page = { id: `${this.id} N${n}`, data: { status: "wait", recognition: `recognition ${n}`, text: "", workW: null, question: "" }, input: { drawn: `photo ${n}` }, clean: null, checked: false, version: 0, other: false };
        tab.pages.splice(below(tab.pages.length + 1), 0, added);
        this.jobs.push(session.choose(added.id));
        save(`add ${added.id}`, { list: list(), pages: tab.change(added), covers: new Map([...covers(), [added.id, `cover photo ${n}`]]) }); return;
      }
      case "delete": {
        if (tab.pages.length < 2) return;
        ended();
        const mark: DeletedMark = { until: n, index: at };
        if (once(2)) tab.type("question", `unsent ${n}`, page.id);
        tab.pages.splice(at, 1); tab.undo = { page, at, mark };
        save(`delete ${page.id}`, { list: list(), covers: covers(), marks: new Map<string, MarkChange>([[page.id, { from: null, to: mark }]]) }); return;
      }
      case "undo": {
        const u = tab.undo; if (!u) return;
        tab.undo = undefined; tab.pages.splice(u.at, 0, u.page);
        save(`undo ${u.page.id}`, { list: list(), covers: covers(), marks: new Map([[u.page.id, { from: u.mark, to: null }]]) },
          () => { if (once(2)) for (const other of this.tabs) if (other !== tab) ended(other); }); return;   // The Undo of the other tab often ends right after.
      }
      case "end": ended(); return;
      case "turn": this.say(`${tab.name} turns to ${page.id}`); this.jobs.push(session.choose(page.id)); return;
      case "language": tab.lang = `language ${n}`; save(tab.lang, { details: new Map([["lang", { value: tab.lang }]]) }); return;
      case "retry": this.act(tab, "retry", session.retry(), answer => { if (answer !== "refused") expect(session.isUnsaved(), "the answer says whether anything waits").toBe(answer === "unsaved"); }); return;
      // The tab's own changes, on their way or stored, must never look like another tab's.
      case "ask": this.act(tab, "ask", session.overtaken().then(refusal => (refusal ? "refused" as const : "saved" as const), () => "unsaved" as const)); return;
      case "remove":
        if (once(12)) { this.act(tab, "remove", session.remove().then(r => (r === "changed" ? "refused" as const : "saved" as const), () => "unsaved" as const), answer => {
          if (answer !== "saved") return;
          for (const t of tab.typed) if (t.session === session) tab.givenUp.add(t.input);   // Whoever deleted it first.
          if (tab.session === session) tab.close();
        }); }
        return;
      case "open": return;   // By the caller, who waits for it.
    }
  }

  async go() {
    const { below, once, pick } = this.random, names = ["P", "Q", "R"].slice(0, 1 + below(3)), ids = names.map(x => `${this.id} ${x}`);
    device.fault = () => null;
    const picture = (type: string) => new Blob([], { type });
    const r = await storage.write(action({
      list: ids, covers: new Map([[ids[0], "cover photo p"]]), details: new Map([["title", { value: "same" }], ["lang", { value: "language 0" }]]),
      pages: new Map(ids.map((id, i) => [id, { data: { status: i === 1 ? "wait" : "done", recognition: "first", text: i === 1 ? "" : `stored ${names[i]}`, workW: i === 1 ? null : `result ${names[i]}`.toLowerCase() }, pictures: { inputBlob: picture(`photo ${names[i]}`), cleanBlob: i === 1 ? null : picture(`result ${names[i]}`) } }])),
    }), { bookId: this.id, known: undefined, next: "first", isNew: () => true }) as Applied;
    this.book = r.book; this.rows = r.rows;

    let trouble = 0;
    device.fault = () => (this.failNext.count-- > 0 ? this.failNext.fault : trouble === 1 ? "no new data" : trouble === 2 ? "no writes" : trouble === 3 && below(2) ? "late abort" : trouble === 4 && once(3) ? "unreachable" : null);
    const open = async (tab: Tab, load = false) => {
      const refused = tab.sessions.refusal(this.id), opened = await tab.sessions.open(this.id, { load }).catch(() => null);
      if (refused && opened?.state === "open") { expect(load, "nothing but Load gives a refusal up").toBe(true);
        expect(tab.sessions.refusal(this.id), "text stays until the newest version is shown").toBe(refused);
        if (once(4)) { count("loaded, not shown"); return "refused"; }
        tab.sessions.dismiss(refused); count("loaded"); for (const i of refused.texts) tab.givenUp.add(i);
      }
      this.say(`${tab.name} opens: ${opened?.state ?? "cannot read"}`); count(`open ${opened?.state ?? "failed"}`);
      if (opened) tab.show(opened); else if (refused) expect(tab.sessions.refusal(this.id), "text stays until the newest version is there").toBe(refused);
      return opened?.state;
    };
    for (const tab of this.tabs) await open(tab);
    for (let i = 0; i < 28 && !this.error; i++) {
      if (once(4)) trouble = once(3) ? 1 + below(4) : 0;
      const tab = pick(this.tabs);
      tab.broken = once(3); tab.slow = once(2);
      for (let j = below(5); j > 0; j--) await tick();
      if (once(8)) await this.settled();
      if (!tab.session?.saving() && tab.session && tab.sessions.refusal(this.id)) tab.close();
      if (!tab.session || !tab.pages.length) { if (await open(tab, below(3) > 0) === "missing") break; } else if (once(9)) await open(tab); else this.step(tab);
    }

    // The device works again: everything that can be stored is.
    trouble = 0; this.failNext.count = 0;
    for (const tab of this.tabs) tab.broken = false;
    await this.settled(); this.failNext.count = 0;   // The device works again also after removing a page has failed.
    for (const tab of this.tabs) {
      if (!tab.session) continue;
      const session = tab.session;
      if (await session.retry() !== "refused") expect([session.isUnsaved(), session.saving()], "nothing waits any more").toEqual([false, null]); else tab.close();
    }
    await this.settled();
    for (const tab of this.tabs) this.compare(tab);
  }

  /** Whether the page is gone, or still deleted with exactly this mark. */
  isDeleted(id: string, mark: DeletedMark) { const row = this.rows.get(id); return !row || sameMark(row.deleted, mark); }

  /** At the end: what is on screen is on the device, and no typed text is lost. */
  compare(tab: Tab) {
    const { session } = tab, refusal = tab.sessions.refusal(this.id);
    if (session && this.book && session.revision === this.book.revision) {
      count("compared with the screen");
      expect([this.book.title, this.book.lang, this.book.pageIds]).toEqual([tab.title, tab.lang, tab.pages.map(p => p.id)]);
      for (const p of tab.pages) {
        const row = this.rows.get(p.id)!;
        expect(drawn(row.inputBlob)).toBe(drawn(p.input));
        if (!p.other && p.data.status === "done") expect([tab.shown(row).data, drawn(row.cleanBlob), !!row.checked]).toEqual([p.data, drawn(p.clean), p.checked]);
      }
      const unsent = tab.typed.filter(t => !t.sent).map(t => t.input);
      expect(session.drafts.all().filter(i => !unsent.includes(i)), "text that is stored is not kept").toEqual([]);
    }
    for (const [id, mark] of tab.uncleaned) {
      if (!session || !this.isDeleted(id, mark)) continue;
      count("deleted, cleaning up failed");
      expect(session.drafts.all().filter(i => i.page === id), "nobody is asked about the text of a deleted page").toEqual([]);
    }
    if (this.commits.some(c => c.tab === tab && c.bookGone)) return;
    for (const { session: s, input, recognition } of tab.typed) {
      if (tab.typed.some(t => t.session === s && t.input !== input && t.input.field === input.field && t.input.page === input.page && tab.typed.findIndex(x => x.input === t.input) > tab.typed.findIndex(x => x.input === input))) continue;   // Typed over.
      const own = this.commits.filter(c => c.tab === tab), field = input.field, page = input.page;
      const kept = (session === s && s.drafts.all().includes(input)) || refusal?.texts.includes(input);
      const stored = own.some(c => (page ? c.result?.put.some(row => row.id === page && row[field] === input.text) : c.result?.book?.title === input.text)) || (field === "title" && input.text === "same");
      const gone = page && (tab.cleaned.has(page) || (tab.ended.has(page) && !this.rows.has(page)) || own.some(c => c.result?.remove.includes(page) || c.result?.put.some(row => row.id === page && field === "text" && row.recognition !== recognition)));
      const loaded = tab.givenUp.has(input);
      count(kept ? "text kept" : stored ? "text stored" : gone ? "text gone with its page or recognition" : "text given up");
      expect(kept || stored || gone || loaded, `"${input.text}" is neither stored nor kept`).toBe(true);
    }
  }
}

it("whatever two tabs do, no newer work is replaced and nothing is lost without a word", { timeout: 20_000 * effort }, async () => {
  try {
    for (let seed = start + 1; seed <= start + 500 * effort; seed++) {
      const run = new Run(seed);
      try { await run.go(); if (run.error) throw run.error; } catch (e) { throw new Error(`Seed ${seed}: ${(e as Error).message}\n${run.trace.slice(-40).join("\n")}`, { cause: e }); }
    }
  } finally { device.fault = () => null; }
  if (process.env.RANDOM_COUNTS) console.log(Object.fromEntries([...seen].sort()));
  for (const what of ["result kept", "photo not ready", "ask refused", "ask saved", "content", "filled", "purged", "checked", "replaced", "cover", "opened again", "open refused", "open failed", "result adopted", "result kept on screen", "compared with the screen", "text stored", "text kept", "check unsaved", "replace unsaved", "replace skipped", "Undo after opening", "remove saved", "loaded", "order stored", "retry unsaved"])
    expect(seen.get(what) ?? 0, what).toBeGreaterThan(5);
});
