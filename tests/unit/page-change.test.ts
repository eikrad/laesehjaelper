import { describe, expect, it } from "vitest";
import { action, project, type Row } from "../../src/bookchange";
import { pageChange, pageFrom, type PageContent, pageResult, sameText } from "../../src/page-change";

const file = (text: string) => new Blob([text]), canvas = (drawn: string) => ({ drawn }) as unknown as HTMLCanvasElement;
const row = (more: Partial<Row> = {}): Row => ({
  id: "p1", bookId: "b", lang: "da", status: "done", recognition: "r1", text: "Hej", rawText: "Hej", paras: [{ text: "Hej" }], workW: 10, workH: 20, corners: null,
  question: "", inputBlob: file("crop"), photoBlob: file("photo"), cleanBlob: file("background"), ...more,
});

describe("What is stored of a page on screen", () => {
  it("is what was read, if nothing has changed: every field comes back, and storing it again writes nothing", () => {
    for (const stored of [
      row({ checked: true, manualEdits: true, phraseCues: { text: "Hej", cues: [1] }, ocrRegions: [{ x0: 0, y0: 0, x1: 1, y1: 1 }] }), row({ status: "wait", cleanBlob: null }),
      { id: "p1", bookId: "b", lang: "da", status: "done", text: "Kun tekst" } satisfies Row,
    ]) {
      const page = pageFrom(stored), rows = new Map([["p1", stored]]);
      const after = project({ book: { id: "b", pageIds: ["p1"] }, rows }, action({ pages: new Map([["p1", pageChange(page)]]) }), { bookId: "b", known: "", next: "new", isNew: () => false });
      expect(after).toMatchObject({ outcome: "stored", put: [], revision: undefined });
    }
  });
  it("names every picture: the device's own file, else the canvas it is made from, or that there is none", () => {
    const crop = file("crop"), photo = canvas("photo");
    const { data, pictures } = pageChange({ ...pageFrom(row()), inputBlob: crop, canvas: canvas("drawn from the file"), photoBlob: null, photo, cleanBlob: undefined });
    expect(pictures).toEqual({ inputBlob: crop, photoBlob: photo, cleanBlob: null });
    expect(pictures!.inputBlob).toBe(crop); expect(pictures!.photoBlob).toBe(photo);
    expect(Object.keys(data)).not.toEqual(expect.arrayContaining(["inputBlob", "canvas"]));
  });
  it("leaves out what belongs to the screen, the deletion and older versions of the app", () => {
    const { data } = pageChange({ ...pageFrom(row({ revision: "old", deleted: { until: 1, index: 0 } })), img: "blob:x", progress: 1, changeVersion: 4, error: "?" } as PageContent);
    expect(Object.keys(data).sort()).toEqual(["corners", "lang", "manualEdits", "ocrRegions", "paras", "phraseCues", "question", "rawText", "recognition", "status", "text", "workH", "workW"]);
  });
  it("waits for recognition unless it is done, also while it is running or after it has failed", () => {
    for (const status of ["wait", "ocr", "error"] as const) expect(pageChange({ ...pageFrom(row()), status, checked: true }).data).toMatchObject({ status: "wait" });
    expect(pageChange({ ...pageFrom(row()), status: "error", checked: true }).data.checked).toBeUndefined();   // Only a text can have been checked.
    expect(pageChange({ ...pageFrom(row()), checked: true }).data.checked).toBe(true);
  });
  it("is marked as a result only where recognition made it", () => {
    expect(pageResult(pageFrom(row()))).toMatchObject({ data: { text: "Hej" }, result: true });
    expect(pageChange(pageFrom(row()))).not.toHaveProperty("result");
  });
  it("takes the typed texts along", () => {
    const input = { field: "text", page: "p1", text: "Hej" } as const;
    expect(pageChange(pageFrom(row()), [input]).inputs).toEqual([input]);
  });
});

describe("A page as it is shown from its record", () => {
  it("has a picture that is not stored yet as the canvas it was given", () => {
    const crop = canvas("crop"), photo = canvas("photo");
    expect(pageFrom(row({ inputBlob: crop, photoBlob: photo, status: "wait" }))).toMatchObject({ canvas: crop, photo, inputBlob: null, photoBlob: null });
    const stored = row();
    expect(pageFrom(stored)).toMatchObject({ canvas: undefined, photo: undefined, inputBlob: stored.inputBlob, photoBlob: stored.photoBlob });
  });
});

describe("Whether a page still shows the text that was checked", () => {
  const page = pageFrom(row());
  it("does after it was read again, moved in the book or got a question", () => {
    expect(sameText(page, pageFrom(row({ cleanBlob: file("background"), question: "Hvem?", deleted: { until: 1, index: 0 } })))).toBe(true);
  });
  it("does not after a correction, another recognition or another result of the same one", () => {
    for (const other of [{ text: "Hej!" }, { recognition: "r2" }, { paras: [{ text: "Hej", lh: 3 }] }, { status: "wait" }]) expect(sameText(page, pageFrom(row(other)))).toBe(false);
  });
});
