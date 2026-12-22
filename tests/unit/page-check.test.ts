import { describe, expect, it } from "vitest";
import { pageState } from "../../src/page-check";

describe("The state of a page while an adult prepares a book", () => {
  it("Follows recognition: waiting, recognising, ready or failed", () => {
    expect((["wait", "ocr", "done", "error"] as const).map(status => pageState({ status })))
      .toEqual(["waiting", "recognising", "ready", "failed"]);
  });
  it("Counts a page as checked only while its text is recognised", () => {
    expect((["wait", "ocr", "done", "error"] as const).map(status => pageState({ status, checked: true })))
      .toEqual(["waiting", "recognising", "checked", "failed"]);
  });
  it("Reads a page from an older book, or one with an unusable mark, as ready", () => {
    expect(pageState({ status: "done", checked: undefined })).toBe("ready");
    expect(pageState({ status: "done", checked: "true" as unknown as boolean })).toBe("ready");
  });
});
