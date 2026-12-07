import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { SAMPLE_TEXT, sampleFiles, showsColours, trialMode } from "../../src/sample";

describe("sample page", () => {
  it("Has a short self-made text in every book language", () => {
    expect(Object.keys(SAMPLE_TEXT).sort()).toEqual(["da", "de", "en"]);
    expect(SAMPLE_TEXT.da).toMatch(/^Det lille pindsvin/);
    expect(SAMPLE_TEXT.de).toMatch(/^Der kleine Igel/);
    expect(SAMPLE_TEXT.en).toMatch(/^The little hedgehog/);
  });

  it("Finds the prepared page for the book language, and the Danish one for any other language", () => {
    expect(sampleFiles("de")).toEqual({ data: "sample/de.json", photo: "sample/de-photo.jpg", clean: "sample/de-clean.jpg" });
    expect(sampleFiles("fr")).toEqual(sampleFiles("da"));
  });
});

describe("the prepared sample the app ships", () => {
  for (const lang of Object.keys(SAMPLE_TEXT)) it(`Shows the same words in its ${lang} photo and reading view, and stays small`, () => {
    const files = sampleFiles(lang);
    const page = JSON.parse(fs.readFileSync(`assets/${files.data}`, "utf8"));
    expect(page.lang).toBe(lang);
    expect(page.text).toBe(SAMPLE_TEXT[lang]);
    // One text box for each paragraph, in a page of known size: the reader places the text by them.
    expect(page.paras).toHaveLength(SAMPLE_TEXT[lang].split("\n\n").length);
    expect(page.workW).toBeGreaterThan(0);
    expect(page.workH).toBeGreaterThan(page.workW);
    const size = fs.statSync(`assets/${files.photo}`).size + fs.statSync(`assets/${files.clean}`).size + fs.statSync(`assets/${files.data}`).size;
    expect(size).toBeLessThan(100_000);
  });
});

describe("trying coloured syllables in the sample", () => {
  it("Shows the reader's own choice until the parent tries something", () => {
    for (const mode of ["aus", "farbe", "boegen", "beides", "morf"]) expect(trialMode(mode, undefined)).toBe(mode);
  });

  it("Adds syllable colours to whatever the reader has", () => {
    expect(trialMode("aus", true)).toBe("farbe");
    expect(trialMode("boegen", true)).toBe("beides");
    expect(trialMode("farbe", true)).toBe("farbe");
    expect(trialMode("beides", true)).toBe("beides");
    expect(trialMode("morf", true)).toBe("farbe");
  });

  it("Takes syllable colours away again, keeping the reader's arcs", () => {
    expect(trialMode("farbe", false)).toBe("aus");
    expect(trialMode("beides", false)).toBe("boegen");
    expect(trialMode("boegen", false)).toBe("boegen");
    expect(trialMode("aus", false)).toBe("aus");
  });

  it("Knows which modes show syllable colours", () => {
    expect(["aus", "farbe", "boegen", "beides", "morf"].filter(showsColours)).toEqual(["farbe", "beides"]);
  });
});
