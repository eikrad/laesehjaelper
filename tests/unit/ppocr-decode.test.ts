import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { ALPHABET, CLASSES } from "../../src/ppocr/alphabet";
import { characters, type Char, readSteps, splitWords } from "../../src/ppocr/decode";
import { answers } from "./ppocr-steps";

const read = (a: ReturnType<typeof answers>): Char[] => characters(readSteps(a.data, a.steps, a.classes));
const text = (cs: Char[]) => cs.map(c => c.text).join("");

describe("From the model's answers to characters", () => {
  it("Reads each character once, also when it covers several steps, and doubled letters twice", () => {
    expect(text(read(answers("bold og")))).toBe("bold og");
    expect(text(read(answers("kat")))).toBe("kat");
    const long = answers("aa"), K = long.classes, a = CLASSES.indexOf("a");
    expect(text(read(long))).toBe("aa");
    long.data.fill(0, 2 * K, 3 * K); long.data[2 * K + a] = 1;   // No blank between them: one long "a".
    const [c] = read(long);
    expect(c).toMatchObject({ text: "a", from: 1, to: 4, mid: 2.5 });
  });
  it("Adds up the chances of a letter that the model's alphabet has twice", () => {
    const both = CLASSES.flatMap((c, i) => c === "ø" ? [i] : []);
    expect(both).toHaveLength(2);
    const a = answers("so"), at = 3 * a.classes;
    a.data[at + CLASSES.indexOf("o")] = 0.4; a.data[at + both[0]] = 0.3; a.data[at + both[1]] = 0.3;
    const cs = read(a);
    expect(text(cs)).toBe("sø"); expect(cs[1].p).toBeCloseTo(0.6, 5);
  });
  it("Keeps letters of other languages apart from the Danish ones", () => {
    expect(text(read(answers("Möller", { 1: { "ø": 0.45 } })))).toBe("Möller");
    expect(text(read(answers("Jäger à la")))).toBe("Jäger à la");
  });
  it("Refuses answers that do not fit the alphabet", () => {
    // The list in the model's own description: one character per line, some of them in quotes.
    const own = fs.readFileSync("assets/ppocr/latin_PP-OCRv5_mobile_rec.yml", "utf8").split("character_dict:\n")[1].trimEnd().split("\n").map(l => {
      const c = l.replace(/^ *- /, "");
      return c === "''''" ? "'" : c.replace(/^(['"])(.+)\1$/, "$2");
    });
    expect(ALPHABET).toEqual(own);
    expect(() => readSteps(new Float32Array(20), 2, 10)).toThrow("alphabet");
    expect(() => readSteps(new Float32Array(20), 2, CLASSES.length)).toThrow("alphabet");
  });
  it("Parts words at spaces, however many there are", () => {
    expect(splitWords(read(answers("  den lille  kat "))).map(text)).toEqual(["den", "lille", "kat"]);
    expect(splitWords([])).toEqual([]);
  });
});
