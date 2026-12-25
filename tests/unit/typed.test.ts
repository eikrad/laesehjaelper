import { expect, it } from "vitest";
import { createDrafts } from "../../src/typed";

it("only the very input that was stored is settled, not a later one with the same words", () => {
  const drafts = createDrafts(), first = drafts.type("title", "X");
  drafts.type("title", "Y");
  const last = drafts.type("title", "X");
  drafts.settle([first]);
  expect(drafts.latest("title")).toBe(last);
  drafts.settle([last]);
  expect(drafts.all()).toEqual([]);
});

it("each field of each page has its own text, and a page that is gone takes only its own along", () => {
  const drafts = createDrafts();
  for (const [field, page] of [["title"], ["text", "P"], ["question", "P"], ["text", "Q"]] as const) drafts.type(field, `${field} ${page}`, page);
  drafts.type("text", "newer", "P");
  expect(drafts.all().map(i => i.text).sort()).toEqual(["newer", "question P", "text Q", "title undefined"]);
  drafts.dropPage("P");
  expect(drafts.all().map(i => i.text).sort()).toEqual(["text Q", "title undefined"]);
});
