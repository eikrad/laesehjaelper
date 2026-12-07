import { describe, expect, it } from "vitest";
import { bookLanguage, firstPhotoLanguage } from "../../src/book-language";

describe("The book language beside the first photo of a new book", () => {
  it("Starts with the language chosen for new books and asks until a photo is accepted", () => {
    const choice = firstPhotoLanguage("de");
    expect(choice.language).toBe("de");
    expect(choice.asking).toBe(true);
  });

  it("A matching default is accepted as it is", () => {
    const choice = firstPhotoLanguage("da");
    expect(choice.accept()).toBe("da");
    expect(choice.asking).toBe(false);
  });

  it("A language changed before accepting applies to the first photo and every later photo of the batch", () => {
    const choice = firstPhotoLanguage("de");
    choice.choose("da");
    expect(choice.language).toBe("da");
    expect([choice.accept(), choice.accept(), choice.accept()]).toEqual(["da", "da", "da"]);
  });

  it("A skipped first photo leaves the choice open for the next photo", () => {
    const choice = firstPhotoLanguage("de");
    choice.choose("en");
    expect(choice.asking).toBe(true);
    expect(choice.language).toBe("en");
  });

  it("After the first photo is accepted the book's language is settled", () => {
    const choice = firstPhotoLanguage("da");
    choice.accept();
    choice.choose("en");
    expect(choice.accept()).toBe("da");
  });
});

describe("The language of a saved book", () => {
  it("Is the language of its first page", () => {
    expect(bookLanguage([{ lang: "da" }, { lang: "en" }], "de")).toBe("da");
  });

  it("A book without pages takes the language chosen for new books", () => {
    expect(bookLanguage([], "de")).toBe("de");
  });
});
