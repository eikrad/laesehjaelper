import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { action, type Detail, type PageChange } from "../../src/bookchange";
import * as storage from "../../src/bookstorage";
import { allBooks } from "../../src/db";
import { createSessions } from "../../src/sessions";
import { device, failing, failingNext } from "./storage-faults";
import { book, canvas, edit, marks, newMark, pageChange, photo, seenIn, tab, title, uid } from "./session-tabs";
import { putRecord } from "./stored-record";

describe("typed text is kept until exactly that input is stored", () => {
  it("a correction that failed is settled by the check that stores it, so the book opens again", async () => {
    const b = await book("P", "Q"), P = b.page("P"), a = tab(), other = tab(), mine = await a.session(b.id);
    const input = mine.drafts.type("text", "corrected", P), corrected = pageChange("corrected", { inputs: [input] });
    expect(await failing("late abort", () => mine.save(edit(P, corrected)))).toBe("unsaved");
    expect(mine.drafts.all()).toEqual([input]);
    expect(await mine.commit(P, { ...corrected, check: true })).toBe("saved");
    expect([(await b.now()).pages.P, mine.drafts.all()]).toEqual(["corrected+", []]);
    await (await other.session(b.id)).save(edit(b.page("Q"), "from the other tab"));
    expect((await a.sessions.open(b.id)).state).toBe("open");
  });

  it("trying again settles what it stores", async () => {
    const b = await book("P", "Q"), a = tab(), mine = await a.session(b.id);
    const first = mine.drafts.type("title", "New"), question = mine.drafts.type("question", "Why?", b.page("P"));
    await failing("no new data", async () => {
      await mine.save(title("New", first));
      await mine.save(edit(b.page("P"), pageChange("stored P", { inputs: [question] }, { question: "Why?" })));
    });
    expect(mine.drafts.all()).toEqual([first, question]);
    expect([await mine.retry(), mine.drafts.all()]).toEqual(["saved", []]);
    expect((await b.now()).title).toBe("New");
  });

  it("a title is not saved while the only photo of its new book is not ready", async () => {
    const a = tab(), id = `${(await book("P")).id} new`, mine = a.sessions.create(id), N = `${id} N`;
    a.encoder.broken = true;
    expect(await mine.save(photo(N, [N]))).toBe("unsaved");
    const input = mine.drafts.type("title", "My book");
    expect(await mine.save(title("My book", input))).toBe("unsaved");
    expect(await mine.save(action({ list: [N] })), "an order alone has nowhere to go either").toBe("unsaved");
    expect([mine.drafts.all(), mine.isUnsaved()]).toEqual([[input], true]);
    a.encoder.broken = false;
    expect([await mine.retry(), mine.drafts.all()]).toEqual(["saved", []]);
    expect((await allBooks<{ id: string; title: string }>()).find(r => r.id === id)?.title).toBe("My book");
  });

  it("what waits behind one page says nothing about the text of another", async () => {
    const b = await book("P", "Q"), a = tab(), mine = await a.session(b.id), [P, Q] = b.ids;
    const onP = mine.drafts.type("text", "new page", P), onQ = mine.drafts.type("text", "corrected", Q);
    a.encoder.broken = true;
    expect(await mine.save(edit(P, pageChange("new page", { inputs: [onP], pictures: { inputBlob: canvas("new crop") } })))).toBe("unsaved");
    expect(await mine.save(edit(Q, pageChange("corrected", { inputs: [onQ] })))).toBe("saved");
    expect(mine.drafts.all()).toEqual([onP]);
  });

  it("X, Y and X again, and a question typed after the one that was sent: only what was sent is settled", async () => {
    const b = await book("P"), a = tab(), mine = await a.session(b.id), P = b.page("P");
    const x = mine.drafts.type("title", "X"), one = mine.save(title("X", x));
    const y = mine.drafts.type("title", "Y"), two = mine.save(title("Y", y));
    const again = mine.drafts.type("title", "X");
    const sent = mine.drafts.type("question", "Who?", P), three = mine.save(edit(P, pageChange("stored P", { inputs: [sent] }, { question: "Who?" })));
    const unsent = mine.drafts.type("question", "Who is it?", P);
    expect(await Promise.all([one, two, three])).toEqual(["saved", "saved", "saved"]);
    expect(mine.drafts.all()).toEqual([again, unsent]);
  });

  it("recognising the page again gives up the text it replaces, once that is stored, and not a question", async () => {
    const b = await book("P"), a = tab(), mine = await a.session(b.id), P = b.page("P");
    const text = mine.drafts.type("text", "corrected", P), question = mine.drafts.type("question", "Who?", P);
    const restart = edit(P, pageChange("", { pictures: { cleanBlob: null } }, { status: "wait", recognition: "r2" }));
    await failing("no new data", async () => {
      await mine.save(edit(P, pageChange("corrected", { inputs: [text] })));
      expect(await mine.save(restart)).toBe("unsaved");
    });
    expect(mine.drafts.all()).toEqual([text, question]);
    await mine.retry();
    expect([mine.drafts.all(), (await b.now()).pages.P]).toEqual([[question], "wait"]);
  });

  it("a refusal keeps every text, whatever still finishes afterwards", async () => {
    const b = await book("P", "Q"), a = tab(), other = tab(), mine = await a.session(b.id), [P, Q] = b.ids;
    a.encoder.close();
    const onP = mine.drafts.type("text", "mine", P);
    const saving = mine.save(edit(P, pageChange("mine", { inputs: [onP], pictures: { inputBlob: canvas("mine") } })));
    await expect.poll(() => a.encoder.reached).toBe(1);
    await (await other.session(b.id)).save(edit(Q, "theirs"));
    const opened = await a.sessions.open(b.id);
    expect(opened).toMatchObject({ state: "refused", refusal: { reason: "changed", texts: [onP], work: true } });
    a.encoder.open();
    expect(await saving).toBe("refused");
    expect([a.sessions.refusal(b.id)?.texts, mine.drafts.all()]).toEqual([[onP], [onP]]);
    expect((await b.now()).pages).toEqual({ P: "stored P", Q: "theirs" });
  });
});

describe("a check and a page replaced by whole-book recognition count only once they are stored", () => {
  it("a check on its way is not shown, and does not get into a later correction when it fails", async () => {
    const b = await book("P", "Q"), a = tab(), [P, Q] = b.ids, mine = await a.session(b.id);
    a.encoder.close();
    const crop = mine.save(edit(Q, pageChange("Q", { pictures: { inputBlob: canvas("new crop") } })));
    const check = mine.commit(P, pageChange("stored P", { check: true }));
    const { view } = await a.open(b.id);
    expect([view.rows.get(P)?.checked, mine.saving()]).toEqual([undefined, "check"]);
    await expect.poll(() => a.encoder.reached).toBe(1);
    await failing("late abort", async () => {
      a.encoder.open();
      expect([await crop, await check]).toEqual(["unsaved", "unsaved"]);
    });
    const { id: _id, bookId: _book, inputBlob: _i, photoBlob: _p, cleanBlob: _c, ...data } = view.rows.get(P)!;
    expect(await mine.save(edit(P, { data: { ...data, text: "corrected" } }))).toBe("saved");
    expect((await b.now()).pages).toEqual({ P: "corrected", Q: "Q" });
  });

  it("a check that fails is not made up for later, and an earlier correction stays", async () => {
    const b = await book("P"), a = tab(), P = b.page("P"), mine = await a.session(b.id);
    await failing("no new data", async () => {
      await mine.save(edit(P, "corrected"));
      expect(await mine.commit(P, pageChange("corrected", { check: true }))).toBe("unsaved");
    });
    await mine.retry();
    expect((await b.now()).pages.P).toBe("corrected");
    expect(await mine.commit(P, pageChange("corrected", { check: true }))).toBe("saved");
    const { revision } = mine;
    expect(await mine.commit(P, pageChange("corrected", { check: true }))).toBe("saved");
    expect(mine.revision, "nothing new").toBe(revision);
    await mine.save(edit(P, "corrected again"));
    expect((await b.now()).pages.P, "a correction keeps the check").toBe("corrected again+");
  });

  it("a replacement that fails leaves the correction that waits, and never gets stored later", async () => {
    const b = await book("P", "Q"), a = tab(), [P, Q] = b.ids, mine = await a.session(b.id);
    await failing("no new data", () => mine.save(edit(P, "corrected")));
    const replacement = pageChange("recognised", { pictures: { cleanBlob: canvas("new background") } }, { recognition: "r2" });
    a.encoder.close();
    const replacing = failing("late abort", async () => { const r = mine.commit(P, replacement); a.encoder.open(); return r; });
    expect((await a.open(b.id)).view.rows.get(P)?.text, "not shown before it is stored").toBe("corrected");
    expect(await replacing).toBe("unsaved");
    expect(mine.isUnsaved(P)).toBe(true);
    expect(await mine.save(edit(Q, "next"))).toBe("saved");
    expect((await b.now()).pages).toEqual({ P: "corrected", Q: "next" });
  });

  it("a replacement takes the place of the correction that waits and settles its text, but only if the page is still the same", async () => {
    const b = await book("P"), a = tab(), P = b.page("P"), mine = await a.session(b.id), input = mine.drafts.type("text", "corrected", P);
    await failing("no new data", () => mine.save(edit(P, pageChange("corrected", { inputs: [input] }))));
    const replacement = pageChange("recognised", { pictures: { cleanBlob: canvas("new background") } }, { recognition: "r2" });
    a.encoder.close();
    let current = true;
    const outdated = mine.commit(P, replacement, () => current);
    await expect.poll(() => a.encoder.reached).toBe(1);
    current = false; a.encoder.open();
    expect([await outdated, mine.isUnsaved(P), mine.drafts.all()]).toEqual(["skipped", true, [input]]);
    expect([await mine.commit(P, replacement), mine.isUnsaved(), mine.drafts.all()]).toEqual(["saved", false, []]);
    expect((await b.now()).pages.P).toBe("recognised");
    expect(await seenIn((await b.row("P"))?.cleanBlob)).toBe("new background");
  });

  it("asked for before the other one was stored, a check does not bring the replaced text back, nor does a replacement take a checked one", async () => {
    const b = await book("P", "Q"), a = tab(), [P, Q] = b.ids, mine = await a.session(b.id);
    const replacement = (id: string) => mine.commit(id, pageChange("recognised", {}, { recognition: "r2" })), check = (id: string, text: string) => mine.commit(id, pageChange(text, { check: true }));
    // Nobody can count on having seen the first answer when the second one's turn comes.
    expect(await Promise.all([replacement(P), check(P, "stored P"), check(Q, "stored Q"), replacement(Q)])).toEqual(["saved", "skipped", "saved", "skipped"]);
    expect((await b.now()).pages).toEqual({ P: "recognised", Q: "stored Q+" });
    // Two checks do not disturb each other.
    expect(await Promise.all([check(Q, "stored Q"), mine.save(edit(Q, "corrected")), check(Q, "corrected")])).toEqual(["saved", "saved", "saved"]);
    expect((await b.now()).pages.Q).toBe("corrected+");
  });

  it("a replacement whose picture is not ready takes nothing from a deletion that waits, such as the new cover", async () => {
    const b = await book("P", "Q"), a = tab(), [P, Q] = b.ids, mine = await a.session(b.id);
    await failing("no writes", () => mine.save({ ...marks(P, null, newMark(), [Q]), covers: new Map([[Q, "cover Q"]]) }));
    a.encoder.broken = true;
    expect(await mine.commit(Q, pageChange("recognised", { pictures: { cleanBlob: canvas("new") } }, { recognition: "r2" }))).toBe("unsaved");
    expect((await b.now()).cover).toBe("cover P");
    expect(await mine.retry()).toBe("saved");
    expect(await b.now()).toMatchObject({ list: "Q", cover: "cover Q", pages: { P: "stored P*", Q: "stored Q" } });
  });

  it("a check cannot be part of an ordinary change", async () => {
    const mine = tab().sessions.create(uid());
    // @ts-expect-error A check is stored now or not at all, so only `commit` takes it.
    expect(await mine.save(action({ pages: new Map([["P", pageChange("text", { check: true })]]) }))).toBe("unsaved");
  });

  it("a check does not wait either when nothing of the book can be stored", async () => {
    const id = uid(), N = `${id} N`, mine = tab().sessions.create(id);
    await mine.save(title("My book"));
    expect([await mine.commit(N, pageChange("text", { check: true })), mine.isUnsaved(), mine.isUnsaved(N)]).toEqual(["unsaved", true, false]);
  });

  it("what is checked is what was shown when it was asked for", async () => {
    const b = await book("P"), a = tab(), P = b.page("P"), mine = await a.session(b.id), data = { status: "done", recognition: "r1", text: "stored P" };
    const check = mine.commit(P, { data, check: true });
    data.text = "changed on screen since";
    expect([await check, (await b.now()).pages.P]).toEqual(["saved", "stored P+"]);
  });

  it("a replacement is given up while a new photo of the page is not ready, and the photo is not", async () => {
    const b = await book("P"), a = tab(), P = b.page("P"), mine = await a.session(b.id);
    a.encoder.broken = true;
    await mine.save(edit(P, pageChange("", { pictures: { photoBlob: canvas("new photo") } }, { status: "wait", recognition: "r2" })));
    expect(await mine.commit(P, pageChange("recognised", {}, { recognition: "r3" }))).toBe("unsaved");
    a.encoder.broken = false;
    await mine.retry();
    expect([(await b.now()).pages.P, await seenIn((await b.row("P"))?.photoBlob)]).toEqual(["wait", "new photo"]);
  });
});

it("the language chosen last stays when the photo of an earlier choice is stored late", async () => {
  const b = await book("P", "Q"), a = tab(), [P, Q] = b.ids, mine = await a.session(b.id);
  const read = (id: string, lang: string, picture?: string) => edit(id, pageChange("", { pictures: picture ? { inputBlob: canvas(picture) } : {} }, { status: "wait", recognition: `${id} ${lang}`, lang }), { details: new Map([["lang", { value: lang, page: id }]]) });
  a.encoder.broken = true;
  await mine.save(read(P, "de", "new"));
  expect((await b.now()).lang).toBe("da");
  await mine.save(read(Q, "en"));
  a.encoder.broken = false;
  expect(await mine.retry()).toBe("saved");
  expect([(await b.now()).lang, (await b.row("P"))?.lang, (await b.row("Q"))?.lang]).toEqual(["en", "de", "en"]);
  await failing("no new data", async () => { for (const [id, lang] of [[P, "de"], [Q, "en"], [P, "da"]]) await mine.save(read(id, lang)); });
  await mine.retry();
  expect((await b.now()).lang).toBe("da");
});

describe("two tabs recognise the same page", () => {
  const result = (name: string) => pageChange(`text ${name}`, { result: true, pictures: { cleanBlob: canvas(`background ${name}`) } }, { paras: [{ raw: name }] });
  const pictures = async (b: Awaited<ReturnType<typeof book>>) => { const r = await b.row("P"); return [r?.text, await seenIn(r?.cleanBlob), r?.paras]; };

  it("a result stored beside a photo that waits does not make the other tab outdated", async () => {
    const b = await book("P", "Q?"), a = tab(), other = tab(), [P, Q] = b.ids, N = b.page("N"), mine = await a.session(b.id), theirs = await other.session(b.id);
    a.encoder.broken = true;
    await mine.save(photo(N, [P, Q, N]));
    a.encoder.broken = false; const { revision } = mine; a.encoder.broken = true;
    expect(await mine.save(edit(Q, pageChange("recognised", { result: true })))).toBe("saved");
    expect([(await b.now()).pages.Q, mine.revision]).toEqual(["recognised", revision]);
    expect(await theirs.save(edit(P, "from the other tab"))).toBe("saved");
  });

  it("the later result is not stored, and its tab learns the one that is", async () => {
    const b = await book("P?", "Q"), a = tab(), other = tab(), P = b.page("P"), mine = await a.session(b.id);
    await (await other.session(b.id)).save(edit(P, result("B")));
    expect(await mine.save(edit(P, result("A")))).toBe("saved");
    expect(a.told.newer.map(r => [r.id, r.text])).toEqual([[P, "text B"]]);
    // Adopted with its pictures, which are the device's: that is no change.
    const [{ status, recognition, text, paras, cleanBlob }] = a.told.newer, before = mine.revision;
    await mine.save(edit(P, { data: { status, recognition, text, paras }, pictures: { cleanBlob: cleanBlob as Blob } }));
    expect([mine.revision, a.told.newer.length], "and it is told once").toEqual([before, 1]);
    // Shown now: a check of it is a check of what is stored.
    const { view } = await a.open(b.id), row = view.rows.get(P)!;
    await mine.commit(P, { data: { status: row.status, recognition: row.recognition, text: row.text, paras: row.paras }, pictures: { cleanBlob: row.cleanBlob as Blob }, check: true });
    expect([await pictures(b), (await b.now()).pages.P]).toEqual([["text B", "background B", [{ raw: "B" }]], "text B+"]);
  });

  it.each(["a question", "a check", "a queued correction"])("%s made on the result that was too late never puts its text on the other's background", async what => {
    const b = await book("P?", "Q"), a = tab(), other = tab(), P = b.page("P"), mine = await a.session(b.id), own = result("A");
    await (await other.session(b.id)).save(edit(P, result("B")));
    const seen = { data: own.data, pictures: own.pictures };
    if (what === "a queued correction") {
      const both = [mine.save(edit(P, own)), mine.save(edit(P, { ...seen, data: { ...seen.data, text: "corrected A" } }))];
      expect(await Promise.all(both)).toEqual(["saved", "saved"]);
      expect(a.told.newer, "the adult goes on with their own page").toEqual([]);
      expect(await pictures(b)).toEqual(["corrected A", "background A", [{ raw: "A" }]]);
      return;
    }
    await mine.save(edit(P, own));
    // A reader who was not interrupted still sees the tab's own result.
    if (what === "a check") await mine.commit(P, { ...seen, check: true });
    else await mine.save(edit(P, { ...seen, data: { ...seen.data, question: "Who?" } }));
    expect(await pictures(b)).toEqual(["text A", "background A", [{ raw: "A" }]]);
    expect([(await b.row("P"))?.question, (await b.row("P"))?.checked]).toEqual(what === "a check" ? [undefined, true] : ["Who?", undefined]);
  });

  it("a check of the result that was too late, if it comes to nothing, does not leave that result on screen without a word", async () => {
    const b = await book("P?", "Q"), a = tab(), other = tab(), P = b.page("P"), mine = await a.session(b.id), own = result("A");
    await (await other.session(b.id)).save(edit(P, result("B")));
    const saving = mine.save(edit(P, own)), check = mine.commit(P, { data: own.data, pictures: own.pictures, check: true }, () => { expect(a.told.newer, "not while it may still be stored").toEqual([]); return false; });
    expect([await saving, await check]).toEqual(["saved", "skipped"]);
    expect(a.told.newer.map(r => r.text)).toEqual(["text B"]);
  });

  it.each(["before", "while"])("opening the book %s a check of the result that was too late is stored shows what the device then has", async when => {
    const b = await book("P?", "Q"), a = tab(), other = tab(), P = b.page("P"), mine = await a.session(b.id), own = result("A");
    await (await other.session(b.id)).save(edit(P, result("B")));
    await mine.save(edit(P, own));
    expect(a.told.newer.length).toBe(1);   // The reader goes on with the text on screen all the same.
    const early = when === "before";
    if (early) { a.encoder.close(); void mine.save(edit(b.page("Q"), pageChange("stored Q", { pictures: { inputBlob: canvas("new crop") } }))); } else a.reading.close();
    const opening = a.open(b.id);
    if (!early) await expect.poll(() => a.reading.reached).toBe(2);
    // The screen has not been told yet that it shows another text.
    const check = mine.commit(P, { data: own.data, pictures: own.pictures, check: true }, () => { a.reading.open(); return true; });
    const text = early ? (await opening).view.rows.get(P)?.text : undefined;
    a.encoder.open();
    expect([text ?? (await opening).view.rows.get(P)?.text, await check, (await b.now()).pages.P]).toEqual(early ? ["text B", "skipped", "text B"] : ["text A", "saved", "text A+"]);
  });

  it("a correction of the result that was too late wins although it failed at first: nothing is told, and its check stays", async () => {
    const b = await book("P?", "Q"), a = tab(), other = tab(), P = b.page("P"), mine = await a.session(b.id), own = result("A");
    const corrected = { data: { ...own.data, text: "corrected A" }, pictures: own.pictures };
    await (await other.session(b.id)).save(edit(P, result("B")));
    a.encoder.broken = true;
    await Promise.all([mine.save(edit(P, own)), mine.save(edit(P, corrected))]);
    expect([mine.isUnsaved(P), a.told.newer]).toEqual([true, []]);
    a.encoder.broken = false; a.encoder.close();
    const checking = mine.commit(P, { ...corrected, check: true });
    expect((await a.open(b.id)).view.rows.get(P)?.text).toBe("corrected A");
    a.encoder.open();
    expect([await checking, (await b.now()).pages.P, a.told.newer]).toEqual(["saved", "corrected A+", []]);
  });

  it("a refused tab is told of no result any more: the page may belong to a newer session", async () => {
    const b = await book("P?", "Q"), a = tab(), other = tab(), [P, Q] = b.ids, mine = await a.session(b.id), theirs = await other.session(b.id), own = result("A");
    await theirs.save(edit(P, result("B")));
    const saving = mine.save(edit(P, own));
    let waiting = () => {};
    const slow = mine.commit(P, { data: own.data, pictures: { ...own.pictures, inputBlob: canvas("slow") }, check: true }, () => { waiting(); return true; });
    await saving;
    a.encoder.close(); a.encoder.reached = 0;
    await new Promise<void>(done => { waiting = done; void theirs.save(edit(Q, "theirs")).then(() => a.encoder.open()); });
    expect([await slow, a.told.newer]).toEqual(["refused", []]);
  });

  it("the shelf shows no page, so it ends no check", async () => {
    const b = await book("P?"), a = tab(), other = tab(), P = b.page("P"), mine = await a.session(b.id), own = result("A");
    await (await other.session(b.id)).save(edit(P, result("B")));
    await mine.save(edit(P, own));
    a.encoder.close();
    const crop = mine.save(title("New")), check = mine.commit(P, { data: own.data, pictures: { ...own.pictures, inputBlob: canvas("crop") }, check: true });
    await a.sessions.shelf([]);
    a.encoder.open();
    expect([await crop, await check]).toEqual(["saved", "saved"]);
  });

  // Read again, a page keeps the text and background it has until there are others. Should there be none, they are its result.
  describe("and one of them could only keep what the page had before", () => {
    const paras = (name: string) => [{ raw: name }];
    async function readAgain(finished = true) {
      const b = await book("P", "Q"), a = tab(), other = tab(), P = b.page("P"), { session: mine, view } = await a.open(b.id), row = view.rows.get(P)!;
      const pictures = { inputBlob: row.inputBlob as Blob, cleanBlob: row.cleanBlob as Blob };
      const keeps = (status: string, recognition: string, more: object = {}, change: object = {}) => ({ data: { status, recognition, text: "stored P", paras: paras("P"), ...more }, pictures, ...change });
      await mine.save(edit(P, keeps("wait", "r2")));
      const theirs = await other.session(b.id), win = () => theirs.save(edit(P, pageChange("text B", { result: true, pictures: { cleanBlob: canvas("background B") } }, { recognition: "r2", paras: paras("B") })));
      if (finished) await win();
      return { b, a, other, P, mine, keeps, win, late: () => mine.save(edit(P, keeps("done", "r2", {}, { result: true }))) };
    }

    it.each(["a check", "a correction", "a queued correction", "a question", "a correction that failed at first"])("%s of it stays on its own background", async what => {
      const { b, mine, P, keeps, late } = await readAgain();
      const change = what === "a question" ? keeps("done", "r2", { question: "Who?" }) : what === "a check" ? keeps("done", "r2") : keeps("done", "r2", { text: "corrected P" });
      if (what === "a queued correction") await Promise.all([late(), mine.save(edit(P, change))]);
      else {
        await late();
        if (what === "a check") expect(await mine.commit(P, { ...change, check: true })).toBe("saved");
        else if (what === "a correction that failed at first") { expect(await failing("no new data", () => mine.save(edit(P, change)))).toBe("unsaved"); expect(await mine.retry()).toBe("saved"); }
        else await mine.save(edit(P, change));
      }
      expect(await pictures(b)).toEqual([what === "a check" || what === "a question" ? "stored P" : "corrected P", "background P", paras("P")]);
      expect((await b.row("P"))?.checked).toBe(what === "a check" ? true : undefined);
    });

    it.each(["before the late result is reported", "after it"])("reading it once more %s keeps them together", async when => {
      const { b, a, other, mine, P, keeps, late } = await readAgain();
      const again = () => mine.save(edit(P, keeps("wait", "r3")));
      if (when === "after it") { await late(); await again(); } else { await Promise.all([late(), again()]); expect(a.told.newer, "their page is read anew").toEqual([]); }
      expect((await pictures(b)).slice(1), "while it waits").toEqual(["background P", paras("P")]);
      // This time nobody else is first, and it can only keep them again.
      await mine.save(edit(P, keeps("done", "r3", {}, { result: true })));
      expect(await pictures(b)).toEqual(["stored P", "background P", paras("P")]);
      expect((await other.sessions.open(b.id)).state).toBe("open");
    });

    it("a correction asked for before the other tab was first stays on its own background as well", async () => {
      const { b, a, mine, P, keeps, win, late } = await readAgain(false);
      a.encoder.close();
      const slow = mine.save(edit(b.page("Q"), pageChange("stored Q", { pictures: { inputBlob: canvas("slow") } }))), both = [late(), mine.save(edit(P, keeps("done", "r2", { text: "corrected P" })))];
      await win(); a.encoder.open(); await Promise.all([slow, ...both]);
      expect(await pictures(b)).toEqual(["corrected P", "background P", paras("P")]);
    });

    it("once the other tab's result is shown, a change of it needs no new picture", async () => {
      const { b, a, mine, P, late } = await readAgain();
      await late();
      const [row] = a.told.newer, made = a.encoder.reached;
      await mine.save(edit(P, { data: { status: "done", recognition: "r2", text: "corrected B", paras: row.paras }, pictures: { inputBlob: row.inputBlob as Blob, cleanBlob: row.cleanBlob as Blob } }));
      expect([await pictures(b), a.encoder.reached]).toEqual([["corrected B", "background B", paras("B")], made]);
    });

    it("opened while it waits, the page still has its own background to go back to", async () => {
      const { b, P, win } = await readAgain(false), c = tab(), { session: third, view } = await c.open(b.id), { status: _wait, bookId: _book, id: _id, inputBlob, cleanBlob, ...data } = view.rows.get(P)!;
      await win();
      await third.save(edit(P, { data: { ...data, status: "done" }, pictures: { inputBlob: inputBlob as Blob, cleanBlob: cleanBlob as Blob } }));
      expect(await pictures(b)).toEqual(["stored P", "background P", paras("P")]);
    });
  });

  it("a page brought back while it still waited here keeps the other tab's result", async () => {
    const b = await book("P?", "Q"), a = tab(), other = tab(), [P, Q] = b.ids, mark = newMark(), mine = await a.session(b.id);
    await mine.save(marks(P, null, mark, [Q]));
    await (await other.session(b.id)).save(edit(P, result("B")));
    expect(await mine.save({ ...marks(P, mark, null, [P, Q]), pages: edit(P, pageChange("", { pictures: { cleanBlob: null } }, { status: "wait" })).pages })).toBe("saved");
    expect(await pictures(b)).toEqual(["text B", "background B", [{ raw: "B" }]]);
  });

  it("pictures the device has are neither made nor written again, and a change without a difference is none", async () => {
    const b = await book("P"), a = tab(), P = b.page("P"), { session: mine, view } = await a.open(b.id), row = view.rows.get(P)!, crop = canvas("new crop");
    await mine.save(edit(P, pageChange("corrected", { pictures: { inputBlob: crop, cleanBlob: row.cleanBlob as Blob } })));
    const { revision } = mine, made = a.encoder.reached;
    for (let i = 0; i < 2; i++) expect(await mine.save(edit(P, pageChange("corrected", { pictures: { inputBlob: crop, cleanBlob: row.cleanBlob as Blob } })))).toBe("saved");
    expect([mine.revision, a.encoder.reached]).toEqual([revision, made]);
    // Reading gives new objects for the same pictures. Those shown before are the device's all the same.
    const again = (await a.open(b.id)).view.rows.get(P)!;
    for (const cleanBlob of [row.cleanBlob, again.cleanBlob]) await mine.save(edit(P, pageChange("corrected", { pictures: { inputBlob: again.inputBlob as Blob, cleanBlob: cleanBlob as Blob } })));
    expect(mine.revision).toBe(revision);
    const fresh = await tab().open(b.id), shown = fresh.view.rows.get(P)!;
    await fresh.session.save(edit(P, pageChange("corrected", { pictures: { cleanBlob: shown.cleanBlob as Blob } })));
    expect(fresh.session.revision).toBe(revision);
  });

  it("the photo and crop of a page that waits are the device's as well", async () => {
    const b = await book("P?"), a = tab(), P = b.page("P"), mine = await a.session(b.id), crop = canvas("new crop"), photoBlob = canvas("new photo");
    const waits = () => mine.save(edit(P, pageChange("", { pictures: { inputBlob: crop, photoBlob } }, { status: "wait" })));
    await waits();
    const { revision } = mine;
    expect([await waits(), mine.revision]).toEqual(["saved", revision]);
  });

  it("a picture is made once, however often storing it fails, and an encoder's error only makes it wait", async () => {
    const b = await book("P"), a = tab(), P = b.page("P"), mine = await a.session(b.id);
    a.encoder.fails = true;
    expect(await mine.save(edit(P, pageChange("corrected", { pictures: { inputBlob: canvas("new crop") } })))).toBe("unsaved");
    a.encoder.fails = false; a.encoder.reached = 0;
    await failing("late abort", () => mine.retry());
    expect([await mine.retry(), a.encoder.reached, await seenIn((await b.row("P"))?.inputBlob)]).toEqual(["saved", 1, "new crop"]);
  });
});

describe("work that cannot be stored any more can always be reached", () => {
  it("opening a book shows the refusal when an Undo that waits cannot happen any more", async () => {
    const b = await book("P", "Q"), a = tab(), other = tab(), [P, Q] = b.ids, mark = newMark(), mine = await a.session(b.id);
    await mine.save(marks(P, null, mark, [Q]));
    const theirs = await other.session(b.id);
    expect(await failing("no new data", () => theirs.save(marks(P, mark, null, [P, Q])))).toBe("unsaved");
    const input = theirs.drafts.type("text", "typed into the page brought back", P);
    await mine.end(P, mark);
    expect(await other.sessions.open(b.id)).toMatchObject({ state: "refused", refusal: { reason: "changed", texts: [input] } });
    expect(await theirs.retry()).toBe("refused");
    expect((await b.now()).list).toBe("Q");
  });

  it("the shelf shows a book that was deleted in the other tab as long as text of it is only here", async () => {
    const b = await book("P"), a = tab(), other = tab(), mine = await a.session(b.id);
    mine.drafts.type("question", "Who?", b.page("P"));
    await (await other.session(b.id)).remove();
    expect(await a.sessions.shelf([])).toMatchObject([{ book: { id: b.id, title: "Title" }, state: "unsaved" }]);
    expect(await a.sessions.open(b.id)).toMatchObject({ state: "refused", refusal: { reason: "deleted", texts: [{ text: "Who?" }] } });
    expect(await a.sessions.shelf([])).toMatchObject([{ book: { id: b.id, title: "Title" }, state: "refused" }]);
    a.sessions.dismiss(a.sessions.refusal(b.id)!);
    expect(await a.sessions.shelf([])).toEqual([]);
  });

  it("the shelf shows a book as this tab will leave it", async () => {
    const b = await book("P", "Q"), a = tab(), mine = await a.session(b.id), quiet = await book("P");
    await failing("no new data", async () => { await mine.save(title("New")); await mine.choose(b.page("Q")); });
    const stored = await allBooks<{ id: string }>(), shelf = await a.sessions.shelf(stored.filter(r => r.id === b.id || r.id === quiet.id));
    expect(shelf).toMatchObject([{ book: { id: b.id, title: "New", lastPage: 1 }, state: "unsaved" }, { book: { id: quiet.id, title: "Title" } }]);
    expect(shelf[1].state).toBeUndefined();
    expect(await failing("unreachable", () => a.sessions.shelf([]))).toMatchObject([{ book: { id: b.id }, state: "unsaved" }]);
  });

  it("a new book without a page is on no shelf and cannot be opened, whatever its title", async () => {
    const a = tab(), id = uid(), mine = a.sessions.create(id);
    await mine.save(title("My book", mine.drafts.type("title", "My book")));
    expect([await a.sessions.shelf([]), await a.sessions.open(id)]).toEqual([[], { state: "missing" }]);
  });

  it("text whose saving is on its way is not called unsaved on the shelf, text that was only typed is", async () => {
    const b = await book("P"), a = tab(), mine = await a.session(b.id), saving = mine.save(title("New", mine.drafts.type("title", "New")));
    expect((await a.sessions.shelf([])).map(s => s.state)).toEqual([undefined]);
    await saving;
    mine.drafts.type("question", "Who?", b.page("P"));
    expect((await a.sessions.shelf([])).map(s => s.state)).toEqual(["unsaved"]);
  });

  it("a new book that is only in memory opens while the device cannot be read; a stored one is an error and keeps its work", async () => {
    const a = tab(), b = await book("P"), id = `${b.id} new`, N = `${id} N`, created = a.sessions.create(id), mine = await a.session(b.id);
    await failing("unreachable", async () => {
      await created.save(photo(N, [N])); await created.save(title("My book"));
      expect(await a.sessions.open(id)).toMatchObject({ state: "open", session: created, view: { book: { title: "My book" }, list: [N] } });
      await mine.save(title("New"));
      await expect(a.sessions.open(b.id)).rejects.toThrow();
    });
    expect(await a.sessions.open(b.id)).toMatchObject({ state: "open", session: mine, view: { book: { title: "New" } } });
    expect([await mine.retry(), await created.retry()]).toEqual(["saved", "saved"]);
    expect((await allBooks<{ id: string }>()).some(r => r.id === id)).toBe(true);
  });

  it("refused text goes only when the newest version is there and is still wanted", async () => {
    const b = await book("P"), a = tab(), other = tab(), mine = await a.session(b.id), theirs = await other.session(b.id), input = mine.drafts.type("title", "Mine");
    await theirs.save(title("Theirs"));
    expect(await mine.save(title("Mine", input))).toBe("refused");
    await expect(failing("unreachable", () => a.sessions.open(b.id, { load: true }))).rejects.toThrow();
    expect(a.sessions.refusal(b.id)?.texts).toEqual([input]);
    expect(await failing("unreachable", () => a.sessions.open(b.id)), "the text can be reached without the device").toMatchObject({ state: "refused" });
    expect(a.sessions.atRisk()).toBe(true);
    let current = true; a.reading.reached = 0; a.reading.close();
    const overtaken = a.sessions.open(b.id, { load: true, current: () => current });
    await expect.poll(() => a.reading.reached).toBe(1);
    current = false; a.reading.open();
    expect(await overtaken).toEqual({ state: "overtaken" });
    expect(a.sessions.refusal(b.id)?.texts).toEqual([input]);
    // Reading it is not yet showing it: that can fail as well, and then be tried again.
    const refusal = a.sessions.refusal(b.id)!;
    for (let tries = 0; tries < 2; tries++) {
      const { session, view } = await a.open(b.id, true);
      expect([view.book.title, session.drafts.all(), a.sessions.refusal(b.id), a.sessions.atRisk()]).toEqual(["Theirs", [], refusal, true]);
      expect(await a.sessions.open(b.id)).toMatchObject({ state: "refused", refusal: { texts: [input] } });
    }
    a.sessions.dismiss(refusal);
    expect([a.sessions.refusal(b.id), a.sessions.atRisk(), (await a.sessions.open(b.id)).state]).toEqual([undefined, false, "open"]);
  });

  it("showing the newest version ends the refusal it was loaded for, not a later one of the same book", async () => {
    const b = await book("P"), a = tab(), other = tab(), mine = await a.session(b.id), theirs = await other.session(b.id);
    await theirs.save(title("Theirs")); await mine.save(title("Mine", mine.drafts.type("title", "Mine")));
    const early = a.sessions.refusal(b.id)!, next = await a.session(b.id, true);
    await theirs.save(title("Theirs again")); const input = next.drafts.type("title", "Mine again"); await next.save(title("Mine again", input));
    a.sessions.dismiss(early);
    expect(a.sessions.refusal(b.id)?.texts).toEqual([input]);
  });

  it("whoever shows it hears which pages wait for a file of their photo, and nothing about a check or another reason", async () => {
    const b = await book("P", "Q"), a = tab(), mine = await a.session(b.id), [P, Q] = b.ids;
    a.encoder.broken = true;
    expect(await mine.save(edit(P, pageChange("new", { pictures: { inputBlob: canvas("new crop") } })))).toBe("unsaved");
    expect(a.told.notReady).toEqual([P]);
    expect(await mine.commit(Q, pageChange("replaced", { pictures: { inputBlob: canvas("a crop") } }))).toBe("unsaved");
    expect(a.told.notReady, "a replaced page does not wait").toEqual([P]);
    await failing("no writes", () => mine.save(title("New")));
    expect(a.told.notReady, "it was the device this time").toEqual([P]);
    await mine.retry(); expect(a.told.notReady).toEqual([P, P]);
    a.encoder.broken = false;
    expect([await mine.retry(), a.told.notReady.length]).toEqual(["saved", 2]);
  });

  describe("asked before new work whether another tab was first", () => {
    it("a session with nothing to lose ends without anything to keep", async () => {
      const b = await book("P"), a = tab(), mine = await a.session(b.id);
      expect(await mine.overtaken()).toBeUndefined();
      await (await tab().session(b.id)).save(title("Theirs"));
      expect(await mine.overtaken()).toEqual({ bookId: b.id, reason: "changed", book: expect.objectContaining({ title: "Title" }), texts: [], work: false });
      expect([a.sessions.refusal(b.id), a.sessions.atRisk(), await mine.save(title("Mine"))]).toEqual([undefined, false, "refused"]);
      expect((await a.sessions.shelf([(await storage.read(b.id)).book!])).map(s => [s.book.title, s.state])).toEqual([["Theirs", undefined]]);
      expect((await a.open(b.id)).view.book.title).toBe("Theirs");
    });
    it("typed text and work are kept as after a change that was refused", async () => {
      const b = await book("P"), a = tab(), mine = await a.session(b.id), input = mine.drafts.type("title", "Mine");
      await (await tab().session(b.id)).save(title("Theirs"));
      const refusal = await mine.overtaken();
      expect([refusal?.texts, refusal?.work]).toEqual([[input], false]);
      expect([a.sessions.refusal(b.id), await mine.overtaken()]).toEqual([refusal, refusal]);
    });
    it("a book deleted elsewhere is reported, one deleted here is not", async () => {
      const b = await book("P"), a = tab(), mine = await a.session(b.id);
      await (await tab().session(b.id)).remove();
      expect((await mine.overtaken())?.reason).toBe("deleted");
      const c = await book("P"), here = await a.session(c.id), removing = here.remove();
      expect([await here.overtaken(), await removing, await here.overtaken()]).toEqual([undefined, "stored", undefined]);
    });
    it("its own changes are none of another tab, however fast they come", async () => {
      const b = await book("P", "Q"), a = tab(), mine = await a.session(b.id), asked: Promise<unknown>[] = [];
      for (let i = 0; i < 40; i++) {
        mine.save(i % 3 ? title(`T${i}`) : edit(b.ids[i % 2], `text ${i}`));
        for (let wait = i % 5; wait; wait--) await Promise.resolve();
        asked.push(mine.overtaken());
        if (i % 7 === 0) await new Promise(r => { setTimeout(r); });
      }
      expect(new Set(await Promise.all(asked))).toEqual(new Set([undefined]));
      expect(await mine.save(title("Last"))).toBe("saved");
    });
    it("a book that is not on the device yet is not looked for", async () => {
      const id = `${(await book("P")).id} new`, mine = tab().sessions.create(id);
      expect(await failing("unreachable", () => mine.overtaken())).toBeUndefined();
      expect(await mine.save(photo("N", ["N"]))).toBe("saved");
    });
    it("without an answer of the device, or if it is not wanted any more, the session goes on", async () => {
      const b = await book("P"), mine = await tab().session(b.id);
      await expect(failing("unreachable", () => mine.overtaken())).rejects.toThrow();
      expect(await mine.save(title("Mine"))).toBe("saved");
      await (await tab().session(b.id)).save(title("Theirs"));
      const wanted: string[] = [];
      expect(await mine.overtaken(() => { wanted.push("asked"); return false; })).toBeUndefined();
      expect([wanted, (await mine.overtaken())?.reason]).toEqual([["asked"], "changed"]);
    });
  });

  it("a picture is made into a file once, for the device and for an export", async () => {
    const b = await book("P"), a = tab(), mine = await a.session(b.id), picture = canvas("new"), stored = new Blob(["stored"]);
    a.encoder.broken = true;
    expect(await a.sessions.file(picture, "inputBlob"), "not now").toBeNull();
    a.encoder.broken = false; a.encoder.reached = 0;
    await mine.save(edit(b.ids[0], pageChange("new", { pictures: { inputBlob: picture, photoBlob: null, cleanBlob: null } })));
    const file = await a.sessions.file(picture, "inputBlob");
    expect([a.encoder.reached, await seenIn(file), await a.sessions.file(stored, "inputBlob")]).toEqual([1, "new", stored]);
  });

  it("a picture asked for by two at once is made once, and again only if that failed", async () => {
    const a = tab(), picture = canvas("new"), both = () => Promise.all([a.sessions.file(picture, "inputBlob"), a.sessions.file(picture, "inputBlob")]);
    a.encoder.close(); a.encoder.fails = true;
    const failed = both();
    a.encoder.open();
    expect([await failed, a.encoder.reached]).toEqual([[null, null], 1]);
    a.encoder.fails = false; a.encoder.close();
    const made = both();
    a.encoder.open();
    const [one, other] = await made;
    expect([await seenIn(one), other === one, a.encoder.reached]).toEqual(["new", true, 2]);
  });

  it("a refusal while the book is being read is not passed over, and says what was lost and of which book", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), theirs = await tab().session(b.id), mine = await a.session(b.id);
    await mine.save(title("New"));
    expect((await theirs.save(edit(Q, "theirs")))).toBe("refused");
    const late = await tab().session(b.id);
    await late.save(edit(Q, "theirs"));
    // Refused by the reading, while a change is already being stored.
    a.reading.reached = 0; a.reading.close();
    const opening = a.sessions.open(b.id);
    await expect.poll(() => a.reading.reached).toBe(1);
    mine.drafts.type("question", "Who?", P);
    const saving = mine.save(edit(P, "mine"));
    a.reading.open();
    expect([(await opening).state, await saving]).toEqual(["refused", "refused"]);
    expect(a.sessions.refusal(b.id)).toMatchObject({ reason: "changed", work: true, book: { title: "New" } });
    a.sessions.dismiss(a.sessions.refusal(b.id)!);
    expect(a.sessions.refusal(b.id)).toBeUndefined();
    // Refused by a change, while the book is being read.
    const next = await a.session(b.id);
    await late.save(edit(Q, "theirs again"));
    a.reading.reached = 0; a.reading.close();
    const reading = a.sessions.open(b.id);
    await expect.poll(() => a.reading.reached).toBe(1);
    expect(await next.save(edit(P, "mine"))).toBe("refused");
    a.reading.open();
    expect((await reading).state).toBe("refused");
  });

  it("a book deleted between the notice and loading it says so, and its text can still be copied", async () => {
    const b = await book("P"), a = tab(), other = tab(), mine = await a.session(b.id), theirs = await other.session(b.id), input = mine.drafts.type("title", "Mine");
    await theirs.save(title("Theirs")); await mine.save(title("Mine", input)); await theirs.remove();
    for (const load of [true, false]) expect(await a.sessions.open(b.id, { load })).toMatchObject({ state: "refused", refusal: { reason: "deleted", texts: [input] } });
  });
});

describe("deleting a page and Undo in two tabs", () => {
  it("a page brought back and corrected in the other tab survives the end of the Undo time and an old Undo here", async () => {
    const b = await book("P", "Q", "R"), [P, Q, R] = b.ids, a = tab(), other = tab(), mark = newMark(), mine = await a.session(b.id);
    await mine.save(marks(P, null, mark, [Q, R]));
    const theirs = await other.session(b.id);
    await theirs.save(marks(P, mark, null, [P, Q, R]));
    await theirs.save(edit(P, "theirs"));
    await mine.end(P, mark);
    expect((await b.now()).pages.P).toBe("theirs");
    expect(await (await tab().session(b.id)).save(marks(P, mark, null, [P, Q, R]))).toBe("refused");
    expect((await b.now()).pages.P).toBe("theirs");
  });

  it("an Undo that failed is refused once the page is gone, and the last page cannot be deleted after it", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, mark = newMark(), mine = await tab().session(b.id);
    await mine.save(marks(P, null, mark, [Q]));
    const theirs = await tab().session(b.id);
    await failing("no new data", () => theirs.save(marks(P, mark, null, [P, Q])));
    await mine.end(P, mark);
    expect(await theirs.retry()).toBe("refused");
    expect(await b.now()).toMatchObject({ list: "Q", at: "Q", cover: null, pages: { Q: "stored Q" } });
  });

  it("a result that failed and an Undo that failed keep the recognised text together", async () => {
    const b = await book("P?", "Q"), [P, Q] = b.ids, mark = newMark(), mine = await tab().session(b.id);
    await mine.save(marks(P, null, mark, [Q]));
    await failing("no writes", async () => { await mine.save(edit(P, pageChange("recognised", { result: true }))); await mine.save(marks(P, mark, null, [P, Q])); });
    expect(await mine.retry()).toBe("saved");
    expect((await b.now()).pages).toEqual({ P: "recognised", Q: "stored Q" });
  });

  it("deleting a page takes a correction along that failed, and Undo brings both back", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, mark = newMark(), mine = await tab().session(b.id);
    await failing("late abort", () => mine.save(edit(P, "corrected")));
    await mine.save(marks(P, null, mark, [Q]));
    expect((await b.now()).pages.P).toBe("corrected*");
    await mine.save(marks(P, mark, null, [P, Q]));
    expect(await b.now()).toMatchObject({ list: "P Q", pages: { P: "corrected" } });
  });

  it("a deletion that was never stored, on a device that takes nothing new: the page stays until all of it can be stored", async () => {
    const b = await book("P", "Q", "R"), [P, Q, R] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id);
    await failing("no new data", async () => { await mine.save(marks(P, null, mark, [Q, R])); expect(await mine.end(P, mark)).toBe("unsaved"); });
    expect((await b.now()).pages.P).toBe("stored P");
    expect((await a.open(b.id)).view.list, "this tab hides it").toEqual([Q, R]);
    await mine.retry();
    expect(await b.now()).toMatchObject({ list: "Q R", pages: { Q: "stored Q", R: "stored R" } });
  });

  it("a deletion that was stored is cleaned up without storing anything new; if that fails, the next opening can", async () => {
    const b = await book("P", "Q", "R"), [P, Q, R] = b.ids, a = tab(), first = newMark(), second = newMark(), mine = await a.session(b.id);
    await mine.save(marks(P, null, first, [Q, R]));
    await failing("no new data", () => mine.end(P, first));
    await mine.save(marks(Q, null, second, [R]));
    await failing("no writes", () => mine.end(Q, second));
    expect((await b.now()).pages).toEqual({ Q: "stored Q*", R: "stored R" });
    expect([(await a.open(b.id)).view.rows.has(Q), a.told.failed]).toEqual([false, 1]);
    const later = await tab().open(b.id);
    await later.session.end(Q, later.view.rows.get(Q)!.deleted!);
    expect((await b.now()).pages).toEqual({ R: "stored R" });
  });

  it("a page added and deleted here, whose Undo another tab has ended, is not created again by an Undo with a change", async () => {
    const b = await book("P"), [P] = b.ids, N = b.page("N"), a = tab(), mark = newMark(), mine = await a.session(b.id);
    await mine.save(photo(N, [P, N]));
    await mine.save(marks(N, null, mark, [P]));
    await (await tab().session(b.id)).end(N, mark);
    expect((await b.now()).pages).toEqual({ P: "stored P" });
    expect(await mine.save({ ...photo(N, [P, N]), marks: marks(N, mark, null, []).marks })).toBe("refused");
    expect((await b.now()).pages).toEqual({ P: "stored P" });
    // Also without the mark, as a change of the page alone.
    const again = await a.open(b.id, true), M = b.page("M"), second = newMark();
    await again.session.save(photo(M, [P, M])); await again.session.save(marks(M, null, second, [P]));
    await (await tab().session(b.id)).end(M, second);
    expect(await again.session.save(photo(M, [P, M]))).toBe("refused");
  });

  it("nothing brings a page back whose Undo has ended, and the language chosen on it is stored", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id);
    a.encoder.broken = true;
    await mine.save(photo(P, [P, Q], "new crop", "de"));
    mine.drafts.type("question", "Who?", P);
    expect(await mine.save(marks(P, null, mark, [Q]))).toBe("saved");
    a.encoder.broken = false;
    expect(await mine.end(P, mark)).toBe("saved");
    expect(await mine.save(edit(P, "late"))).toBe("saved");
    expect(await mine.commit(P, pageChange("late", { check: true }))).toBe("skipped");
    expect(await mine.save(edit(P, pageChange("late", { result: true })))).toBe("saved");
    expect([await b.now(), mine.drafts.all()]).toEqual([expect.objectContaining({ list: "Q", lang: "de", pages: { Q: "stored Q" } }), []]);
    expect([mine.isUnsaved(), a.sessions.refusal(b.id)]).toEqual([false, undefined]);
  });
});

describe("a session that was overtaken", () => {
  it("stores nothing of what was asked for behind a slow picture", async () => {
    const b = await book("P", "Q", "R"), [P, Q, R] = b.ids, a = tab(), mine = await a.session(b.id);
    a.encoder.close();
    const work = [
      mine.save(edit(Q, pageChange("mine", { pictures: { inputBlob: canvas("new crop") } }))), mine.save(edit(P, "mine")), mine.commit(R, pageChange("stored R", { check: true })),
      mine.save(marks(P, null, newMark(), [Q, R])), mine.save(title("Mine")), mine.end(P, newMark()),
    ];
    await expect.poll(() => a.encoder.reached).toBe(1);
    await (await tab().session(b.id)).save(title("Theirs"));
    const before = await b.now();
    a.encoder.open();
    expect(await Promise.all(work)).toEqual(Array(6).fill("refused"));
    expect(await b.now()).toEqual(before);
    expect(await mine.remove()).toBe("changed");
    expect(await b.now()).toEqual(before);
  });

  it("does nothing to the newest version once that is loaded, also not with a job that was still running", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mine = await a.session(b.id), theirs = await tab().session(b.id);
    a.encoder.close();
    const old = mine.save(edit(P, pageChange("mine", { pictures: { inputBlob: canvas("mine") } })));
    await expect.poll(() => a.encoder.reached).toBe(1);
    await theirs.save(edit(Q, "theirs"));
    expect((await a.sessions.open(b.id)).state).toBe("refused");
    const { session: newest, view } = await a.open(b.id, true);
    expect([newest === mine, view.rows.get(Q)?.text, newest.saving()]).toEqual([false, "theirs", null]);
    a.encoder.open();
    expect([await old, await mine.save(edit(P, "mine")), await mine.commit(P, pageChange("mine")), await mine.retry()]).toEqual(Array(4).fill("refused"));
    await mine.choose(Q);
    expect(await newest.save(edit(P, "corrected"))).toBe("saved");
    expect(await b.now()).toMatchObject({ at: "P", pages: { P: "corrected", Q: "theirs" } });
  });

  it("starts anew without a word if no adult's work is lost", async () => {
    const b = await book("P", "Q?"), [P, Q] = b.ids, a = tab(), mine = await a.session(b.id), theirs = await tab().session(b.id);
    await failing("no writes", async () => { await mine.save(edit(Q, pageChange("recognised", { result: true }))); await mine.choose(Q); });
    await theirs.save(edit(P, "theirs"));
    const { session, view } = await a.open(b.id);
    expect([session === mine, view.rows.get(P)?.text, session.isUnsaved(), a.sessions.atRisk()]).toEqual([false, "theirs", false, false]);
    const done = session.begin();
    await theirs.save(edit(P, "theirs again"));
    expect((await a.sessions.open(b.id)).state, "whole-book recognition is running").toBe("refused");
    done();
  });

  it("never creates a deleted book again, whatever it does", async () => {
    const b = await book("P"), P = b.page("P"), N = b.page("N"), tabs = [tab(), tab(), tab(), tab(), tab()];
    const sessions = await Promise.all(tabs.map(t => t.session(b.id)));
    expect(await (await tab().session(b.id)).remove()).toBe("stored");
    expect(await Promise.all([
      sessions[0].save(edit(P, "corrected")), sessions[1].save(photo(N, [P, N])), sessions[2].save(title("Mine")), sessions[3].commit(P, pageChange("stored P", { check: true })),
    ])).toEqual(Array(4).fill("refused"));
    await sessions[4].choose(P);
    await sessions[4].save(edit(P, pageChange("late", { result: true })));
    expect(await sessions[4].remove()).toBe("gone");
    expect(await storage.read(b.id)).toEqual({ book: undefined, rows: new Map() });
    expect(await tabs[4].sessions.open(b.id)).toEqual({ state: "missing" });
  });

  it("does not delete the book the other tab has changed; a deletion the device refuses leaves everything", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), other = tab(), mine = await a.session(b.id), theirs = await other.session(b.id);
    await theirs.save(edit(P, "theirs"));
    expect(await mine.remove()).toBe("changed");
    expect(a.sessions.refusal(b.id)).toMatchObject({ reason: "changed", work: true });
    await putRecord("pages", { id: `${b.id} lost`, bookId: b.id, status: "done", text: "not in the list" });
    await failing("no new data", () => theirs.save(edit(Q, "waits")));
    await expect(failing("late abort", () => theirs.remove())).rejects.toThrow();
    expect([Object.keys((await b.now()).pages).length, theirs.isUnsaved(Q)]).toEqual([3, true]);
    expect(await theirs.remove()).toBe("stored");
    expect([(await storage.read(b.id)).rows.size, other.sessions.atRisk()]).toEqual([0, false]);
  });
});

describe("a tab's own saves", () => {
  it("are no conflict with a read that began before they finished", async () => {
    const b = await book("P"), P = b.page("P"), a = tab(), mine = await a.session(b.id);
    mine.drafts.type("title", "typed");
    a.reading.reached = 0; a.reading.close();
    const opening = a.sessions.open(b.id);
    await expect.poll(() => a.reading.reached).toBe(1);
    expect(await mine.save(edit(P, "corrected"))).toBe("saved");
    a.reading.open();
    const opened = await opening;
    expect(opened).toMatchObject({ state: "open", session: mine });
    expect(opened.state === "open" && opened.view.rows.get(P)?.text).toBe("corrected");
  });

  it("hold what was asked for: later changes on screen, and a second edit behind a slow picture", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mine = await a.session(b.id), paras = [{ text: "first" }], order = [Q, P];
    a.encoder.close();
    const moved = mine.save(action({ list: order }));
    order.reverse();
    const one = mine.save(edit(P, pageChange("first", { pictures: { inputBlob: canvas("new crop") } }, { paras })));
    paras[0].text = "second";
    const two = mine.save(edit(P, pageChange("second", {}, { paras })));
    paras[0].text = "changed on screen only";
    const { view } = await a.open(b.id);
    expect(view.rows.get(P)).toMatchObject({ text: "second", paras: [{ text: "second" }] });
    (view.rows.get(P)!.paras as typeof paras)[0].text = "changed in what is shown";
    await expect.poll(() => a.encoder.reached).toBe(1);
    await failing("late abort", async () => { a.encoder.open(); expect(await one).toBe("unsaved"); });
    await Promise.all([two, moved]);
    expect((await b.now()).list).toBe("Q P");
    expect(await b.row("P")).toMatchObject({ text: "second", paras: [{ text: "second" }] });
    expect([await seenIn((await b.row("P"))?.inputBlob), (await b.now()).pages.Q, mine.isUnsaved(Q)]).toEqual(["new crop", "stored Q", false]);
  });

  it("make a page wait whose picture cannot be prepared, and nothing else; then it goes with its cover", async () => {
    const b = await book("P"), P = b.page("P"), N = b.page("N"), a = tab(), mine = await a.session(b.id), theirs = await tab().session(b.id), mark = newMark();
    a.encoder.broken = true;
    expect(await mine.save(photo(N, [N, P]))).toBe("unsaved");
    expect([await b.now(), mine.isUnsaved(N)]).toMatchObject([{ list: "P", cover: "cover P" }, true]);
    expect(await theirs.save(edit(P, pageChange("stored P"))), "nothing has changed").toBe("saved");
    expect(await mine.save(marks(P, null, mark, [N])), "the only stored page").toBe("unsaved");
    expect(await mine.end(P, mark)).toBe("unsaved");
    expect(await mine.save(title("Mine"))).toBe("saved");
    expect(await b.now()).toMatchObject({ title: "Mine", list: "P", cover: "cover P", pages: { P: "stored P" } });
    expect((await a.open(b.id)).view.list).toEqual([N]);
    a.encoder.broken = false;
    expect(await mine.retry()).toBe("saved");
    expect(await b.now()).toMatchObject({ title: "Mine", list: "N", at: "N", cover: "cover new photo", pages: { N: "wait" } });
    expect(await seenIn((await b.row("N"))?.inputBlob)).toBe("new photo");
  });

  it("keep a book from an older version of the app on its page: without revision, list or page revisions", async () => {
    const b = await book("P", "Q", "R"), [P, Q, R] = b.ids, { rows } = await storage.read(b.id);
    await putRecord("books", { id: b.id, title: "Old", lastPage: 1 });
    for (const row of rows.values()) await putRecord("pages", { ...row, revision: "page revision" });
    const mine = await tab().session(b.id), theirs = await tab().session(b.id);
    expect(mine.revision).toBe("");
    expect(await mine.save(action({ list: [Q, P, R] }))).toBe("saved");
    expect(await b.now()).toMatchObject({ list: "Q P R", at: "Q" });
    expect(await theirs.save(title("Theirs"))).toBe("refused");
    await (await tab().session(b.id)).choose(R);
    await mine.save(title("Mine"));
    expect((await b.now()).at).toBe("R");
  });
});

describe("where the book opens", () => {
  it.each([["this tab", "Q"], ["the other tab", "Q"], ["nobody", "N"]])("a new photo is chosen when it is stored, unless %s has turned a page since", async (who, at) => {
    const b = await book("P", "Q"), [P, Q] = b.ids, N = b.page("N"), a = tab(), mine = await a.session(b.id), theirs = await tab().session(b.id);
    a.encoder.close();
    const chosen = mine.choose(N), saving = mine.save(photo(N, [P, Q, N]));
    await chosen;
    if (who === "this tab") await mine.choose(Q);
    if (who === "the other tab") await theirs.choose(Q);
    a.encoder.open();
    expect(await saving).toBe("saved");
    expect((await b.now()).at).toBe(at);
  });

  it("a new page is chosen also if its photo is ready at once", async () => {
    const b = await book("P"), [P] = b.ids, N = b.page("N"), mine = await tab().session(b.id), { pages, ...rest } = photo(N, [P, N]);
    const choosing = mine.choose(N);
    await Promise.all([choosing, mine.save({ ...rest, pages: new Map([[N, { ...pages.get(N)!, pictures: { inputBlob: new Blob(["ready"]) } }]]) })]);
    expect((await b.now()).at).toBe("N");
  });

  it("an earlier choice that is stored does not forget a later one that fails", async () => {
    const b = await book("P", "Q", "R"), mine = await tab().session(b.id);
    let turns = 0;
    device.fault = () => (turns++ ? "no writes" : null);
    try { await Promise.all([mine.choose(b.page("Q")), mine.choose(b.page("R"))]); } finally { device.fault = () => null; }
    expect((await b.now()).at).toBe("Q");
    await mine.retry();
    expect((await b.now()).at).toBe("R");
  });

  it.each([["no new data", false, "Q"], ["no new data", true, "R"], ["unreachable", false, "P"]] as const)(
    "a choice that failed (%s; someone chose since: %s) is stored later only if it is known to be the latest", async (fault, since, at) => {
      const b = await book("P", "Q", "R"), a = tab(), mine = await a.session(b.id);
      await failing(fault, () => mine.choose(b.page("Q")));
      if (since) await (await tab().session(b.id)).choose(b.page("R"));
      expect(await mine.retry()).toBe("saved");
      expect((await b.now()).at).toBe(at);
    });

  it("a choice made while an earlier one is awaited is not taken for a late one", async () => {
    const b = await book("P", "Q", "R"), mine = await tab().session(b.id);
    let turns = 0;
    device.fault = () => (turns++ === 1 ? "no writes" : null);
    try {
      const jobs: Promise<unknown>[] = [mine.choose(b.page("Q")), mine.save(title("New"))];
      for (let i = 0; i < 20; i++) await null;   // The change now waits for the choice.
      await Promise.all([...jobs, mine.choose(b.page("R"))]);
    } finally { device.fault = () => null; }
    expect(await b.now()).toMatchObject({ title: "New", at: "Q" });
    await mine.retry();
    expect((await b.now()).at).toBe("R");
  });

  it("turning a page never makes a tab outdated, nor does it work in an outdated tab as a change", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mine = await a.session(b.id), theirs = await tab().session(b.id);
    await theirs.choose(Q);
    expect(await mine.save(edit(P, "mine"))).toBe("saved");
    await theirs.choose(Q);
    expect([(await b.now()).at, theirs.revision === mine.revision]).toEqual(["Q", false]);
    expect((await a.open(b.id)).session).toBe(mine);
  });
});

describe("what is on its way", () => {
  it("is known from the moment it is asked for until it is stored, checks apart from other work, and says nothing about other books", async () => {
    const b = await book("P", "Q"), quiet = await book("P"), P = b.page("P"), a = tab(), mine = await a.session(b.id), idle = await a.session(quiet.id), told = a.told.changed;
    const check: PageChange = pageChange("stored P", { check: true });
    const saving = mine.save(title("New")), checking = mine.commit(P, check);
    expect([mine.saving(), mine.isUnsaved(), a.sessions.atRisk(), idle.saving(), a.told.changed - told]).toEqual(["check", false, true, null, 2]);
    expect((await a.open(b.id)).view.book.title).toBe("New");
    expect((await a.sessions.shelf([])).map(s => s.state), "on its way, not failed").toEqual([undefined]);
    await Promise.all([saving, checking]);
    expect([mine.saving(), a.sessions.atRisk(), a.told.changed - told]).toEqual([null, false, 4]);
  });

  it("includes a check alone, and long work until each of it has ended", async () => {
    const b = await book("P"), a = tab(), mine = await a.session(b.id), checking = mine.commit(b.page("P"), pageChange("stored P", { check: true }));
    expect(a.sessions.atRisk()).toBe(true);
    await checking;
    const one = mine.begin(), two = mine.begin();
    one(); one();
    expect(a.sessions.atRisk()).toBe(true);
    two();
    expect(a.sessions.atRisk()).toBe(false);
  });

  it("becomes unsaved without a gap when it fails, and a newer title comes before it", async () => {
    const b = await book("P"), a = tab(), mine = await a.session(b.id);
    await failing("no new data", async () => {
      const saving = mine.save(title("Failed"));
      const seen = new Set<boolean>(), watching = setInterval(() => seen.add(a.sessions.atRisk()), 0);
      expect(await saving).toBe("unsaved");
      clearInterval(watching); seen.add(a.sessions.atRisk());
      expect([...seen]).toEqual([true]);
    });
    const again = mine.save(title("Newer"));
    expect((await a.open(b.id)).view.book.title).toBe("Newer");
    await again;
    expect([(await b.now()).title, a.sessions.atRisk(), a.told.failed]).toEqual(["Newer", false, 1]);
  });

  it("does not include where a book was left", async () => {
    const b = await book("P", "Q"), a = tab(), mine = await a.session(b.id), told = a.told.changed, choosing = mine.choose(b.page("Q"));
    expect([a.sessions.atRisk(), mine.saving(), mine.isUnsaved(), a.told.changed]).toEqual([false, null, false, told]);
    await choosing;
  });
});

describe("opening shows exactly the pages there are", () => {
  it.each([["a page that is there", 4, "P"], ["one that is gone", 1, "P"], ["one behind the end", 9, "S"]])(
    "in an old list with a page twice, a deleted, a missing and a forgotten one, on %s", async (_what, lastPage, at) => {
      const b = await book("P", "Q", "R", "S"), [P, Q, R, S] = b.ids, X = b.page("X"), mark = newMark();
      const { book: stored, rows } = await storage.read(b.id);
      await putRecord("pages", { ...rows.get(R)!, deleted: mark });
      const old = { ...stored!, pageIds: [Q, X, R, Q, P], lastPage };
      await putRecord("books", old);
      const a = tab(), { session, view } = await a.open(b.id), list = [Q, P, S];
      expect([view.list, view.book.pageIds, view.book.pageIds![view.book.lastPage!]]).toEqual([list, list, b.page(at)]);
      expect((await storage.read(b.id)).book, "opening repairs nothing").toEqual(old);
      expect([view.book.revision, view.book.updated]).toEqual([old.revision, old.updated]);
      expect([session.isUnsaved(), session.revision, view.rows.get(R)?.deleted]).toEqual([false, stored!.revision, mark]);
      // The first change to the list does.
      await session.save(action({ list: [S, P, Q] }));
      expect((await b.now()).list).toBe("S P Q");
    });
});

it("a book whose last page the old app has deleted opens empty, with its title", async () => {
  const b = await book("P"), row = (await b.row("P"))!;
  await putRecord("pages", { ...row, deleted: newMark() });
  expect((await tab().open(b.id)).view).toMatchObject({ book: { title: "Title", pageIds: [], lastPage: 0 }, list: [] });
});

describe("a book being deleted here that the other tab has changed", () => {
  it.each(["first", "last", "behind a held result"])("is a refusal and not gone, with the deletion asked for %s", async order => {
    const b = await book("P?", "Q"), P = b.page("P"), a = tab(), mine = await a.session(b.id), theirs = await tab().session(b.id);
    await theirs.save(title("Theirs"));
    a.encoder.close();
    if (order === "behind a held result") void mine.save(edit(P, pageChange("recognised", { result: true, pictures: { cleanBlob: canvas("background") } })));
    const early = order === "last" ? a.sessions.open(b.id) : undefined, removing = mine.remove(), opening = early ?? a.sessions.open(b.id);
    expect(a.sessions.atRisk(), "until it has settled").toBe(true);
    const opened = await opening;
    a.encoder.open();
    expect([await removing, opened.state, a.sessions.refusal(b.id)?.reason, a.sessions.refusal(b.id)?.work, (await b.now()).title]).toEqual(["changed", "refused", "changed", true, "Theirs"]);
  });

  it("is simply gone if the other tab has deleted it as well, or if it is opened while it goes", async () => {
    for (const both of [true, false]) {
      const b = await book("P"), a = tab(), mine = await a.session(b.id);
      if (both) await (await tab().session(b.id)).remove();
      expect((await Promise.all([mine.remove(), a.sessions.open(b.id)]))[1]).toEqual({ state: "missing" });
      expect([a.sessions.refusal(b.id), a.sessions.atRisk(), (await storage.read(b.id)).book]).toEqual([undefined, false, undefined]);
    }
  });

  it("is gone, and nothing to be told, if the other tab has deleted it while the deletion here still waits its turn", async () => {
    const b = await book("P?"), a = tab(), mine = await a.session(b.id);
    a.encoder.close();
    void mine.save(edit(b.page("P"), pageChange("recognised", { result: true, pictures: { cleanBlob: canvas("background") } })));
    const removing = mine.remove();
    await (await tab().session(b.id)).remove();
    expect([await a.sessions.open(b.id), a.sessions.refusal(b.id)]).toEqual([{ state: "missing" }, undefined]);
    a.encoder.open();
    expect(await removing).toBe("gone");
  });

  it("is no work any more once the device has refused", async () => {
    const b = await book("P"), a = tab(), mine = await a.session(b.id);
    await expect(failing("no writes", () => mine.remove())).rejects.toThrow();
    expect([a.sessions.atRisk(), (await a.open(b.id)).session]).toEqual([false, mine]);
  });
});

describe("an answer is about what was asked for", () => {
  it("trying again is not done while a page still waits; what has been stored beside it is", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, N = b.page("N"), a = tab(), mine = await a.session(b.id);
    a.encoder.broken = true;
    expect(await mine.save(photo(N, [P, Q, N]))).toBe("unsaved");
    expect([await mine.retry(), mine.isUnsaved(N)]).toEqual(["unsaved", true]);
    expect(await mine.save(action({ list: [N, Q, P] })), "the order waits with its page").toBe("unsaved");
    expect(await b.now()).toMatchObject({ list: "Q P" });
    expect([await mine.save(edit(Q, "corrected")), await mine.save(title("New"))]).toEqual(["saved", "saved"]);
    // A change of a page that is gone is nothing any more, and not another try.
    const mark = newMark();
    await mine.save(marks(P, null, mark, [N, Q])); await mine.end(P, mark);
    expect(await mine.save(edit(P, "late"))).toBe("saved");
    a.encoder.broken = false;
    expect([await mine.retry(), (await b.now()).list]).toEqual(["saved", "N Q"]);
  });

  it("a cover that waits with its page is not stored, and a choice of page alone is nothing that waits", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mine = await a.session(b.id);
    a.encoder.broken = true;
    await mine.save(edit(P, pageChange("", { pictures: { inputBlob: canvas("new") } }, { status: "wait", recognition: "r2" })));
    expect(await mine.save(action({ covers: new Map([[P, "cover new"]]) }))).toBe("unsaved");
    expect(mine.waits()).toBe(true);
    a.encoder.broken = false;
    await mine.retry();
    expect(mine.waits()).toBe(false);
    await failing("no writes", async () => { await mine.choose(Q); expect([await mine.retry(), mine.isUnsaved()]).toEqual(["saved", false]); });
    expect(mine.waits(), "the choice is still to be stored").toBe(true);
    expect([await mine.retry(), (await b.now()).at]).toEqual(["saved", "Q"]);
    // Nothing waits, no choice either: the device is not even asked.
    const { failed } = a.told;
    expect([await failing("unreachable", () => mine.retry()), a.told.failed]).toEqual(["saved", failed]);
  });
});

describe("what is asked for is taken as it is at that moment", () => {
  it("typed texts: one added to the caller's list later is not stored with it", async () => {
    const b = await book("P"), P = b.page("P"), a = tab(), mine = await a.session(b.id);
    for (const how of ["save", "commit"]) {
      const inputs = [mine.drafts.type("text", "first", P)], change = pageChange("first", { inputs });
      const saving = how === "save" ? mine.save(edit(P, change)) : mine.commit(P, { ...change, check: true });
      const second = mine.drafts.type("text", "second", P);
      inputs.push(second);
      await saving;
      expect([mine.drafts.all(), a.sessions.atRisk()]).toEqual([[second], true]);
    }
  });

  it("titles, covers and marks", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, mine = await tab().session(b.id), mark = newMark(), until = mark.until;
    const input = mine.drafts.type("title", "intended"), inputs = [input], detail = { value: "intended", inputs }, setup = { size: 1 }, pictures = { cleanBlob: new Blob(["new"]) }, covers = new Map([[Q, "cover Q"]]), to = { from: null, to: mark };
    const change = action({ list: [Q], details: new Map<string, Detail>([["title", detail], ["setup", { value: setup }]]), pages: edit(Q, pageChange("Q", { pictures })).pages, covers, marks: new Map([[P, to]]) }), saving = mine.save(change);
    detail.value = "later"; setup.size = 2; pictures.cleanBlob = new Blob(["later"]); inputs.push(mine.drafts.type("title", "later")); covers.set(Q, "later"); mark.until = -1;
    await saving;
    expect([await b.now(), (await b.row("P"))?.deleted?.until, mine.drafts.all().map(i => i.text)]).toMatchObject([{ title: "intended", cover: "cover Q" }, until, ["later"]]);
    expect([(await storage.read(b.id)).book?.setup, await seenIn((await b.row("Q"))?.cleanBlob)]).toEqual([{ size: 1 }, "new"]);
    mark.until = until;
    const ending = mine.end(P, mark);
    mark.until = -1;
    await ending;
    expect((await b.now()).pages).toEqual({ Q: "Q" });
  });

  it("and what is shown is a copy", async () => {
    const b = await book("P"), a = tab(), { session, view } = await a.open(b.id);
    Object.assign(view.book, { title: "changed on screen only" }); view.book.pageIds!.push("on screen only");
    expect(view.list).toEqual(b.ids);
    await (await tab().session(b.id)).save(title("Theirs"));
    await session.save(title("Mine"));
    expect(a.sessions.refusal(b.id)?.book?.title).toBe("Title");
  });
});

describe("errors of whoever uses the sessions", () => {
  it("an encoder that throws at once only makes the page wait", async () => {
    const b = await book("P"), P = b.page("P"), N = b.page("N"), told: unknown[] = []; let broken = true;
    const sessions = createSessions({ store: storage, encode: () => { if (broken) throw new Error("No canvas"); return Promise.resolve(new Blob(["made"])); }, uid, now: () => 1, failed: () => {}, newer: () => {}, changed: () => {}, notReady: () => {}, notTold: e => { told.push(e); } });
    const opened = await sessions.open(b.id);
    if (opened.state !== "open") throw new Error(opened.state);
    expect(await opened.session.save(photo(N, [P, N]))).toBe("unsaved");
    expect([sessions.atRisk(), ((await sessions.open(b.id)) as typeof opened).view.list]).toEqual([true, [P, N]]);
    broken = false;
    expect([await opened.session.retry(), (await b.now()).list, told]).toEqual(["saved", "P N", []]);
  });

  it.each(["before it", "after it"])("an error in showing progress (%s) changes no answer, and is told on its own", async when => {
    const b = await book("P?", "Q"), [P, Q] = b.ids, told: unknown[] = []; let breaks = false;
    const draws = () => { if (breaks) throw new Error("Cannot draw"); };
    const sessions = createSessions({ store: storage, encode: async () => null, uid, now: () => 1, failed: draws, newer: draws, changed: draws, notReady: draws, notTold: e => { told.push(e); } });
    const opened = await sessions.open(b.id);
    if (opened.state !== "open") throw new Error(opened.state);
    const { session } = opened;
    breaks = when === "before it";
    const replacing = session.commit(Q, pageChange("recognised", {}, { recognition: "r2" })), saving = session.save(title("New"));
    breaks = true;
    expect([await replacing, await saving, (await b.now()).pages.Q, (await b.now()).title]).toEqual(["saved", "saved", "recognised", "New"]);
    // Neither do errors in telling of a failure or of the other tab's result.
    expect(await failing("no writes", () => session.save(title("Newer")))).toBe("unsaved");
    await (await tab().session(b.id)).save(edit(P, pageChange("theirs", { result: true })));
    expect(await session.save(edit(P, pageChange("mine", { result: true })))).toBe("saved");
    expect(told.length).toBeGreaterThan(4);
  });
});

describe("text on a page whose Undo has ended", () => {
  it("is kept until its deletion has really been stored", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id), theirs = await tab().session(b.id);
    const input = mine.drafts.type("text", "mine", P);
    await failing("late abort", async () => {
      await mine.save(edit(P, pageChange("mine", { inputs: [input] })));
      await mine.save(marks(P, null, mark, [Q]));
      expect(await mine.end(P, mark)).toBe("unsaved");
    });
    expect([mine.drafts.all(), (await a.open(b.id)).view.rows.has(P)], "kept, but hidden").toEqual([[input], false]);
    await theirs.save(title("Theirs"));
    expect(await mine.retry()).toBe("refused");
    expect([a.sessions.refusal(b.id)?.texts, (await b.now()).pages.P]).toEqual([[input], "stored P"]);
  });

  it("goes with the page when a later try stores the deletion", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id);
    mine.drafts.type("question", "Who?", P);
    await failing("no writes", async () => { await mine.save(marks(P, null, mark, [Q])); await mine.end(P, mark); });
    expect(a.sessions.atRisk()).toBe(true);
    expect([await mine.retry(), mine.drafts.all(), a.sessions.atRisk(), (await b.now()).pages]).toEqual(["saved", [], false, { Q: "stored Q" }]);
  });

  it("is kept while the deletion waits for a page that is to take over", async () => {
    const b = await book("P"), P = b.page("P"), N = b.page("N"), a = tab(), mark = newMark(), mine = await a.session(b.id), input = mine.drafts.type("question", "Who?", P);
    a.encoder.broken = true;
    await mine.save(photo(N, [P, N])); await mine.save(marks(P, null, mark, [N]));
    expect([await mine.end(P, mark), mine.drafts.all()]).toEqual(["unsaved", [input]]);
    a.encoder.broken = false;
    expect([await mine.retry(), mine.drafts.all(), (await b.now()).pages]).toEqual(["saved", [], { N: "wait" }]);
  });

  it("goes with a stored deletion, also if only cleaning up fails", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id);
    await mine.save(marks(P, null, mark, [Q]));
    mine.drafts.type("question", "Who?", P);
    await failing("no writes", () => mine.end(P, mark));
    expect([mine.drafts.all(), a.sessions.atRisk(), a.told.failed]).toEqual([[], false, 1]);
  });

  it("is kept with a page the other tab has brought back", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id);
    await mine.save(marks(P, null, mark, [Q]));
    const input = mine.drafts.type("question", "Who?", P);
    await (await tab().session(b.id)).save(marks(P, mark, null, [P, Q]));
    await mine.end(P, mark);
    expect(await a.sessions.open(b.id)).toMatchObject({ state: "refused", refusal: { reason: "changed", texts: [input] } });
  });
});

describe("a stored deletion whose cleaning up fails", () => {
  /** P is deleted and stored with a question typed on it; then its Undo ends while the device fails. */
  async function deleted(before: (b: Awaited<ReturnType<typeof book>>, mark: ReturnType<typeof newMark>) => Promise<unknown>, how: { fault: "unreachable" | "early abort"; unread: boolean }) {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id), input = mine.drafts.type("question", "Who is there?", P);
    expect(await mine.save(marks(P, null, mark, [Q]))).toBe("saved");
    await before(b, mark);
    expect(await failingNext(how.unread ? 2 : 1, how.fault, () => mine.end(P, mark)), "the deletion was stored").toBe("saved");
    expect(a.told.failed).toBe(1);
    return { b, a, mine, input, mark };
  }
  const restore = async (b: Awaited<ReturnType<typeof book>>, mark: ReturnType<typeof newMark>) => expect(await (await tab().session(b.id)).save(marks(b.ids[0], mark, null, b.ids))).toBe("saved");
  const ways = [
    { fault: "unreachable", unread: false }, { fault: "early abort", unread: false }, { fault: "unreachable", unread: true }, { fault: "early abort", unread: true },
  ] as const;

  it.each(ways)("keeps the text if the other tab has brought the page back ($fault; reading fails as well: $unread)", async how => {
    const { b, a, mine, input } = await deleted(restore, how);
    expect([mine.drafts.all(), a.sessions.atRisk()]).toEqual([[input], true]);
    expect(await a.sessions.open(b.id)).toMatchObject({ state: "refused", refusal: { reason: "changed", texts: [input] } });
    expect((await b.now()).pages.P).toBe("stored P");
  });

  it("keeps the text if the other tab has brought the page back and deleted it again: that Undo is still open", async () => {
    const { b, a, input } = await deleted(async (b, mark) => { await restore(b, mark); expect(await (await tab().session(b.id)).save(marks(b.ids[0], null, newMark(), [b.ids[1]]))).toBe("saved"); }, { fault: "unreachable", unread: false });
    expect(await a.sessions.open(b.id)).toMatchObject({ state: "refused", refusal: { texts: [input] } });
  });

  describe.each([
    ["still has exactly this mark", async () => {}],
    ["is gone", async (b: Awaited<ReturnType<typeof book>>, mark: ReturnType<typeof newMark>) => { await (await tab().session(b.id)).end(b.ids[0], mark); }],
  ])("if the page %s, nobody is asked about its text", (_what, before) => {
    it.each(ways)("($fault; reading fails as well: $unread)", async how => {
      const { b, a, mine, input } = await deleted(before, how);
      // Unknown until the device can be read: it might have been brought back.
      expect([mine.drafts.all(), a.sessions.atRisk()]).toEqual(how.unread ? [[input], true] : [[], false]);
      const { changed } = a.told, { session, view } = await a.open(b.id);
      expect([session === mine, view.list, mine.drafts.all(), a.sessions.atRisk()]).toEqual([true, [b.page("Q")], [], false]);
      expect(a.told.changed - changed, "whoever shows that something would be lost hears of it").toBe(how.unread ? 1 : 0);
      const reads = a.reading.reached;
      await mine.save(title("Mine"));
      expect(a.reading.reached, "it is known now").toBe(reads);
    });

    it.each(["opening", "trying again", "another change", "the shelf"])("once %s has read the book, also if the other tab has changed something else", async what => {
      const { b, a, mine } = await deleted(before, { fault: "unreachable", unread: true });
      await (await tab().session(b.id)).save(title("Theirs"));
      if (what === "trying again") expect(await mine.retry()).toBe("saved");
      if (what === "another change") expect(await mine.save(title("Mine"))).toBe("refused");
      if (what === "the shelf") await a.sessions.shelf([]);
      if (what === "opening") expect((await a.open(b.id)).view.book.title).toBe("Theirs");
      expect([a.sessions.atRisk(), a.sessions.refusal(b.id)?.texts ?? []]).toEqual([false, []]);
    });
  });

  it("is not settled by a read from before", async () => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id), input = mine.drafts.type("question", "Who?", P);
    await mine.save(marks(P, null, mark, [Q]));
    a.reading.reached = 0; a.reading.close();
    const opening = a.sessions.open(b.id);
    await expect.poll(() => a.reading.reached).toBe(1);
    await restore(b, mark);
    const ending = failingNext(1, "unreachable", () => mine.end(P, mark));
    await expect.poll(() => a.told.failed).toBe(1);
    a.reading.open();
    await Promise.all([opening, ending]);
    expect([await a.sessions.open(b.id), mine.drafts.all()]).toMatchObject([{ state: "refused", refusal: { texts: [input] } }, [input]]);
  });

  it.each(["marked", "gone"].flatMap(row => ["before", "during"].flatMap(when => ["stored", "without the photo", "failing"].map(how => ({ row, when, how })))))("is found out $when a write that did not know it yet (the page is $row, the write is $how)", async ({ row, when, how }) => {
    const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id);
    a.encoder.broken = true;
    await mine.save(edit(P, pageChange("", { pictures: { inputBlob: canvas("new") } }, { status: "wait", recognition: "r2" })));
    await mine.save(marks(P, null, mark, [Q]));
    expect(mine.isUnsaved(P), "the photo waits, the deletion does not").toBe(true);
    if (row === "gone") await (await tab().session(b.id)).end(P, mark);
    a.encoder.broken = how === "without the photo"; a.encoder.reached = 0; a.encoder.close();
    // Cleaning up fails, and so do both looks at the book before the next change is stored.
    const ending = failingNext(3, "unreachable", async () => {
      void mine.end(P, mark);
      const saved = mine.save(edit(Q, "corrected Q"));
      await expect.poll(() => a.encoder.reached).toBe(1);
      return { saved };
    });
    const { saved } = await ending, opening = a.sessions.open(b.id);
    if (when === "before") await opening;
    // Only what is written from now on fails; a read that has begun goes on.
    const fails = how === "failing", done = failing(fails ? "no writes" : null, () => { a.encoder.open(); return saved; });
    expect([await done, (await opening).state]).toEqual([fails ? "unsaved" : "saved", "open"]);
    expect([mine.isUnsaved(P), mine.isUnsaved(Q), a.sessions.atRisk(), a.sessions.refusal(b.id)]).toEqual([false, fails, fails, undefined]);
    if (fails) expect(await mine.retry()).toBe("saved");
    expect((await b.now()).pages.Q).toBe("corrected Q");
  });

  it("says that a new photo of the page was lost, which nobody typed", async () => {
    for (const restored of [true, false]) {
      const b = await book("P", "Q"), [P, Q] = b.ids, a = tab(), mark = newMark(), mine = await a.session(b.id);
      a.encoder.broken = true;
      await mine.save(edit(P, pageChange("", { pictures: { inputBlob: canvas("new") } }, { status: "wait", recognition: "r2" })));
      await mine.save(marks(P, null, mark, [Q]));
      if (restored) await restore(b, mark);
      await failingNext(1, "early abort", () => mine.end(P, mark));
      expect([mine.isUnsaved(), a.sessions.atRisk()], "it waits only for a page that is there").toEqual([restored, restored]);
      expect(await a.sessions.open(b.id)).toMatchObject(restored ? { state: "refused", refusal: { work: true, texts: [] } } : { state: "open" });
    }
  });
});

it("a session that was let go while its result was being stored says and shows nothing any more", async () => {
  const b = await book("P?"), P = b.page("P"), a = tab(), mine = await a.session(b.id), other = await tab().session(b.id);
  expect(await other.save(edit(P, pageChange("theirs", { result: true })))).toBe("saved");
  expect(await other.save(title("Theirs"))).toBe("saved");
  a.encoder.close();
  const saved = mine.save(edit(P, pageChange("ours", { result: true, pictures: { cleanBlob: canvas("ours") } })));
  await expect.poll(() => a.encoder.reached).toBe(1);
  const opening = a.sessions.open(b.id);   // It sees the new title while the result is on its way to the device.
  a.encoder.open();
  expect([await saved, (await opening).state, a.told.newer]).toEqual(["refused", "open", []]);
  expect((await b.now()).pages.P).toBe("theirs");
});

it("a page's text and background stay together when its result waited while the page was deleted", async () => {
  const b = await book("P?", "Q"), [P, Q] = b.ids, a = tab(), mine = await a.session(b.id), clean = canvas("background");
  a.encoder.broken = true;
  await mine.save(edit(P, pageChange("recognised", { result: true, pictures: { cleanBlob: clean } })));
  await mine.save(marks(P, null, newMark(), [Q]));
  expect(await b.row("P")).toMatchObject({ status: "wait", deleted: {} });
  a.encoder.broken = false;
  expect(await mine.retry()).toBe("saved");
  expect([(await b.row("P"))?.text, await seenIn((await b.row("P"))?.cleanBlob)]).toEqual(["recognised", "background"]);
});

it("a book deleted in the other tab is not on the shelf because of a page choice", async () => {
  for (const retried of [true, false]) {
    const b = await book("P", "Q"), a = tab(), mine = await a.session(b.id);
    await failing("no writes", () => mine.choose(b.page("Q")));
    if (retried) await mine.retry();
    await (await tab().session(b.id)).remove();
    expect(await a.sessions.shelf([])).toEqual([]);
  }
});
