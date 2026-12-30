import { describe, expect, it } from "vitest";
import { bookPosition, resumePage } from "../../src/bookshelf";

describe("resumePage", () => {
  it("Starts an unread book on its first page", () => {
    expect(resumePage(undefined, 3)).toBe(0);
  });
  it("Continues on the last remaining page if later pages were deleted", () => {
    expect(resumePage(8, 3)).toBe(2);
  });
  it("Never opens before the first page", () => {
    expect(resumePage(-1, 3)).toBe(0);
  });
  it("Keeps an empty book on page zero", () => {
    expect(resumePage(2, 0)).toBe(0);
  });
});

describe("bookPosition", () => {
  it("Is at the start for a book that was never opened, and on its first page", () => {
    expect(bookPosition(undefined, 3)).toBe(0);
    expect(bookPosition(0, 3)).toBe(0);
  });
  it("Is halfway on the middle page", () => {
    expect(bookPosition(1, 3)).toBe(0.5);
  });
  it("Is at the end on the last page", () => {
    expect(bookPosition(1, 2)).toBe(1);
    expect(bookPosition(5, 6)).toBe(1);
  });
  it("Stays within the book if later pages were deleted", () => {
    expect(bookPosition(8, 3)).toBe(1);
  });
  it("Says nothing about a book without a page to turn", () => {
    expect(bookPosition(0, 1)).toBeNull();
    expect(bookPosition(0, 0)).toBeNull();
  });
});
