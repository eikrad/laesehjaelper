import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { danishWord, withLoneO } from "../../src/ppocr/danish";
import { type Char, characters, readSteps, splitWords, type Step } from "../../src/ppocr/decode";
import { answers } from "./ppocr-steps";

const LIST = new Set(["ær", "æt", "læs", "søn", "århus", "hånd", "møller", "jæger"]);
const has = (w: string) => LIST.has(w);
type Doubt = Parameters<typeof answers>[1];
const read = (text: string, doubt: Doubt = {}, sure = 1): [Char[], Step[]] => { const a = answers(text, doubt, sure), steps = readSteps(a.data, a.steps, a.classes); return [characters(steps), steps]; };
const word = (text: string, doubt: Doubt = {}, sure = 1): string => { const [chars, steps] = read(text, doubt, sure); return danishWord(splitWords(chars)[0], steps, has); };

describe("The Danish letter æ, read as ae or æe", () => {
  it("Is put back where only that word is listed and the letter was seen", () => {
    expect(word("Laes", { 1: { "æ": 0.3 } })).toBe("Læs");
    expect(word("laes,", { 2: { "æ": 0.1 } })).toBe("læs,");
    expect(word("LAES", { 1: { "Æ": 0.3 } })).toBe("LÆS");
    expect(word("Læes", { 2: { "_": 0.4 } })).toBe("Læs");
  });
  it("Is not made up without a clear trace of it, or when the letters were read surely", () => {
    expect(word("laes")).toBe("laes");
    expect(word("laes", { 1: { "æ": 0.08 } })).toBe("laes");
    expect(word("Læes")).toBe("Læes");
  });
  it("Leaves short words, digits and hyphens alone", () => {
    expect(word("er", { 0: { "æ": 0.45 } })).toBe("er");
    expect(word("et", { 0: { "æ": 0.45 } })).toBe("et");
    expect(word("ER", { 0: { "Æ": 0.45 } })).toBe("ER");
    expect(word("lae5", { 1: { "æ": 0.45 } })).toBe("lae5");
    expect(word("l-aes", { 2: { "æ": 0.45 } })).toBe("l-aes");
    for (const hyphen of "-—") { expect(word(`laes${hyphen}`, { 1: { "æ": 0.45 } })).toBe(`laes${hyphen}`); expect(word(`${hyphen}laes`, { 2: { "æ": 0.45 } })).toBe(`${hyphen}laes`); }
  });
  it("Leaves other letters alone: names, old spellings and foreign words", () => {
    expect(word("son", { 1: { "ø": 0.45 } })).toBe("son");
    expect(word("Aarhus", { 0: { "Å": 0.45 } })).toBe("Aarhus");
    expect(word("Haand", { 1: { "å": 0.45 } })).toBe("Haand");
    expect(word("Möller", { 1: { "ø": 0.45 } })).toBe("Möller");
    expect(word("Jäger", { 1: { "æ": 0.45 } })).toBe("Jäger");
    expect(word("Michael", { 4: { "æ": 0.45 } })).toBe("Michael");
  });
  it("Does not choose between two listed words", () => {
    const two = read("laesae", { 1: { "æ": 0.4 }, 4: { "æ": 0.4 } });
    expect(danishWord(...two, w => w === "læsæ")).toBe("læsæ");
    expect(danishWord(...two, w => w === "læsae" || w === "laesæ")).toBe("laesae");
  });
  it("Leaves words with characters of unusual length alone", () => {
    expect(word("𝑢laes", { 3: { "æ": 0.45 } })).toBe("𝑢laes");
    expect(word("İlaes", { 2: { "æ": 0.45 } })).toBe("İlaes");
  });
  it("Gives up at once on long noise with many possible places", () => {
    let asked = 0;
    const noise = "aeoaeoaeoaeoaeoaeoaeoaeo", [chars, steps] = read(noise, { 0: { "æ": 0.4 } });
    expect(danishWord(chars, steps, () => { asked++; return false; })).toBe(noise);
    expect(asked).toBeLessThan(50);
  });
});

describe("The Danish letter æ, with the word list of the app", () => {
  // As build.ts makes it: base forms only.
  const list = new Set(fs.readFileSync(new URL("../../node_modules/dictionary-da/index.dic", import.meta.url), "utf8").split("\n").slice(1).map(l => l.split("/")[0].trim().toLowerCase()).filter(w => /^[a-zæøåé]{2,}$/.test(w)));
  /** Read with this much doubt in every place where an æ could have been. */
  const doubtful = (text: string, p = 0.4): string => {
    const doubt: Doubt = {};
    for (const m of text.matchAll(/ae|æe/gi)) for (const i of [m.index, m.index + 1]) doubt[i] = { [text[i] === text[i].toLowerCase() ? "æ" : "Æ"]: text[i] === "æ" ? 0 : p };
    const [chars, steps] = read(text, doubt);
    return danishWord(chars, steps, w => list.has(w));
  };
  const both = (words: string) => words.split(" ").flatMap(w => [w, w[0].toUpperCase() + w.slice(1)]);
  it("Is put back in words that are none without it", () => {
    for (const w of both("laes trae vaere glaede aeble")) expect(doubtful(w)).toBe(w.replace("ae", "æ").replace("Ae", "Æ"));
  });
  it("Leaves words and all their forms alone", () => {
    for (const w of both("aer aede aedes aet aes kontraer skalaer spaer dræen træede træet læer israel aerobic koppen kokken domme osende kod kon")) expect(doubtful(w)).toBe(w);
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
