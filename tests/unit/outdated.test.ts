import { expect, it } from "vitest";
import { refusedTexts } from "../../src/outdated-view";
import type { Input } from "../../src/typed";

const typed = (field: Input["field"], text: string, page?: string): Input => ({ field, text, page });

it("lists refused texts as the book is read: the title, then each page's text and question", () => {
  const texts = [typed("question", "Hvem?", "b"), typed("text", "Ny side", "unsaved"), typed("text", "Anden side", "b"), typed("title", "Bogen"), typed("text", "Første side", "a")];
  expect(refusedTexts({ texts, book: { id: "x", pageIds: ["a", "b"] } })).toEqual([
    { field: "title", text: "Bogen" }, { field: "text", number: 1, text: "Første side" }, { field: "text", number: 2, text: "Anden side" },
    { field: "question", number: 2, text: "Hvem?" }, { field: "text", text: "Ny side" },   // A page the device never had has no number.
  ]);
});
it("leaves out a text that was deleted: there is nothing to copy", () => {
  expect(refusedTexts({ texts: [typed("text", " \n", "a"), typed("title", "")], book: undefined })).toEqual([]);
});
