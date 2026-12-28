import { describe, expect, it } from "vitest";
import { danishWord, withLoneO } from "../../src/ppocr/danish";
import { type Char, characters, readSteps, splitWords, type Step } from "../../src/ppocr/decode";
import { answers } from "./ppocr-steps";

const LIST = new Set(["ære", "æt", "ær", "ø", "læs", "træ", "være", "søn", "børn", "børnesang", "højberg", "åbo", "sø", "møller", "bø", "brød", "bønne", "hår", "håret", "bælg",
  "regn", "bue", "sol", "skin", "blå", "hane", "maler", "noel", "køb", "kob", "kæde", "køen", "øre", "tålmodig", "område", "omrøre"]);
const has = (w: string) => LIST.has(w);
type Doubt = Parameters<typeof answers>[1];
const read = (text: string, doubt: Doubt = {}, sure = 1): [Char[], Step[]] => { const a = answers(text, doubt, sure), steps = readSteps(a.data, a.steps, a.classes); return [characters(steps), steps]; };
const word = (text: string, doubt: Doubt = {}, sure = 1): string => { const [chars, steps] = read(text, doubt, sure); return danishWord(splitWords(chars)[0], steps, has); };

describe("Danish letters the recogniser mixes up", () => {
  it("Corrects ae and æe to æ where only that word is listed and the letter was seen", () => {
    expect(word("Laes", { 1: { "æ": 0.3 } })).toBe("Læs");
    expect(word("laes,", { 2: { "æ": 0.1 } })).toBe("læs,");
    expect(word("LAES", { 1: { "Æ": 0.3 } })).toBe("LÆS");
    expect(word("Læes", { 2: { "_": 0.4 } })).toBe("Læs");
  });
  it("Corrects o to ø in the same way", () => {
    expect(word("son", { 1: { "ø": 0.4 } })).toBe("søn");
  });
  it("Changes nothing without a trace of the other letter, or when the letters were read surely", () => {
    expect(word("laes")).toBe("laes");
    expect(word("laes", { 1: { "æ": 0.01 } })).toBe("laes");
    expect(word("son", { 1: { "ø": 0.04 } })).toBe("son");
    expect(word("Læes")).toBe("Læes");
  });
  it("Leaves listed words, their forms and words made of listed ones alone", () => {
    const unchanged = (text: string, at: number, also: string) => {
      const [chars, steps] = read(text, { [at]: { "ø": 0.45 } });
      expect(danishWord(chars, steps, w => has(w) || w === also)).toBe(text);
    };
    unchanged("kob", 1, "køb"); unchanged("koben", 1, "køben"); unchanged("regnsol", 5, "regnsøl");
  });
  it("Leaves short words, digits and hyphens alone", () => {
    expect(word("er", { 0: { "æ": 0.45 } })).toBe("er");
    expect(word("et", { 0: { "æ": 0.45 } })).toBe("et");
    expect(word("ER", { 0: { "Æ": 0.45 } })).toBe("ER");
    expect(word("S0", { 1: { "Ø": 0.45 } })).toBe("S0");
    expect(word("so", { 1: { "ø": 0.45 } })).toBe("so");
    expect(word("s-on", { 2: { "ø": 0.45 } })).toBe("s-on");
  });
  it("Leaves names, old spellings and foreign words alone", () => {
    expect(word("Hojberg", { 1: { "ø": 0.45 } })).toBe("Hojberg");
    expect(word("ABO", { 0: { "Å": 0.45 } })).toBe("ABO");
    expect(word("Aarhus", { 0: { "Å": 0.45 } })).toBe("Aarhus");
    expect(word("Haand", { 1: { "å": 0.45 } })).toBe("Haand");
    expect(word("Møller", { 1: { "ö": 0.45 } })).toBe("Møller");
    expect(word("Möller", { 1: { "ø": 0.45 } })).toBe("Möller");
    expect(word("Jäger", { 1: { "æ": 0.45 } })).toBe("Jäger");
    expect(word("Michael", { 4: { "æ": 0.45 } })).toBe("Michael");
    expect(word("Noel", { 1: { "ø": 0.45 } })).toBe("Noel");
  });
  it("Does not choose between two listed words", () => {
    const [chars, steps] = read("rone", { 1: { "ø": 0.4 } });
    expect(danishWord(chars, steps, w => w === "røne")).toBe("røne");
    const two = read("romo", { 1: { "ø": 0.4 }, 3: { "ø": 0.4 } });
    expect(danishWord(...two, w => w === "rømo" || w === "romø")).toBe("romo");
  });
  it("Leaves words with characters of unusual length alone", () => {
    expect(word("𝑢son", { 2: { "ø": 0.45 } })).toBe("𝑢son");
    expect(word("İson", { 2: { "ø": 0.45 } })).toBe("İson");
  });
  it("Gives up at once on long noise with many possible places", () => {
    let asked = 0;
    const noise = "oaeooaeooaeooaeooaeooaeo", [chars, steps] = read(noise, { 0: { "ø": 0.4 } });
    expect(danishWord(chars, steps, () => { asked++; return false; })).toBe(noise);
    expect(asked).toBeLessThan(50);
  });
});

describe("The Danish word ø", () => {
  const line = (text: string, doubt: Doubt) => withLoneO(...read(text, doubt)).map(c => c.text).join("");
  // "_" is a blank: the recogniser saw a place there but no letter.
  it("Is put back where a place between spaces was left empty and ø was likely", () => {
    expect(line("en _ i", { 3: { "ø": 0.2 } })).toBe("en ø i");
    expect(line("en _.", { 3: { "ø": 0.2 } })).toBe("en ø.");
    expect(line("en _", { 3: { "ø": 0.2 } })).toBe("en ø");
  });
  it("Keeps its case", () => { expect(line("EN _", { 3: { "Ø": 0.2, "ø": 0.05 } })).toBe("EN Ø"); });
  it("Is not made up", () => {
    expect(line("en _ i", { 3: { "ø": 0.02 } })).toBe("en  i");
    expect(line("en _by", { 3: { "ø": 0.3 } })).toBe("en by");
    expect(line("en_ by", { 2: { "ø": 0.3 } })).toBe("en by");
  });
});
