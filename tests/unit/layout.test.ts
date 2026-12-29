import { describe, expect, it } from "vitest";
import { cleanOcr, parasFromOcr } from "../../src/layout";
import type { OcrData, OcrLine, OcrWord } from "../../src/types";

// Helpers for synthetic Tesseract results: words with positions and confidence scores.
const H = 30;   // Line height
function line(y: number, words: [string, number][], x0 = 100, gap = 20): OcrLine {
  let x = x0;
  const ws: OcrWord[] = words.map(([text, confidence]) => {
    const w = text.length * 15;
    const word = { text, confidence, bbox: { x0: x, y0: y, x1: x + w, y1: y + H } };
    x += w + gap;
    return word;
  });
  return { text: words.map((w) => w[0]).join(" "), bbox: { x0, y0: y, x1: x - gap, y1: y + H }, words: ws };
}
const page = (...lines: OcrLine[]): OcrData => ({ blocks: [{ paragraphs: [{ lines }] }] });
const texts = (d: OcrData) => parasFromOcr(d).map((p) => cleanOcr(p.raw));

describe("cleanOcr", () => {
  it("Joins lines within a paragraph and separates paragraphs", () => {
    expect(cleanOcr("Det er\nen bog\n\nNy linje")).toBe("Det er en bog\n\nNy linje");
  });
  it("Removes line-end hyphenation", () => {
    expect(cleanOcr("Schoko-\nlade")).toBe("Schokolade");
  });
  it("Preserves genuine hyphens", () => {
    expect(cleanOcr("En tur til Lille-by")).toBe("En tur til Lille-by");
  });
  it("Optionally converts syllable hyphens in the book into syllable markers", () => {
    expect(cleanOcr("sko-le og mor·gen-en", { bookSyllables: true })).toBe("sko·le og mor·gen·en");
    expect(cleanOcr("hed.der", { bookSyllables: true })).toBe("hed·der");
    expect(cleanOcr("sko-\nle", { bookSyllables: true })).toBe("sko·le");
  });
  it("Discards paragraphs without letters", () => {
    expect(cleanOcr("42\n\nTekst")).toBe("Tekst");
  });
});

describe("parasFromOcr", () => {
  it("Keeps confident lines and combines them into a paragraph", () => {
    const d = page(
      line(100, [["Det", 96], ["bliver", 97], ["en", 97], ["lang", 96], ["tur", 97]]),
      line(140, [["De", 96], ["ser", 95], ["et", 97], ["egern", 96]]),
    );
    expect(texts(d)).toEqual(["Det bliver en lang tur De ser et egern"]);
  });

  it("Filters out low-confidence image noise", () => {
    const d = page(
      line(100, [["FJ", 20], ["|", 42], ["THR", 24]]),            // Noise only
      line(300, [["Det", 96], ["bliver", 97], ["en", 97], ["lang", 96], ["tur", 97]]),
    );
    expect(texts(d)).toEqual(["Det bliver en lang tur"]);
  });

  it("Trims noise after a large gap", () => {
    const l = line(100, [["Det", 96], ["bliver", 97], ["en", 97], ["lang", 96], ["tur", 97]]);
    l.words.push({ text: "SK", confidence: 26, bbox: { x0: 900, y0: 100, x1: 950, y1: 130 } });
    expect(texts(page(l))).toEqual(["Det bliver en lang tur"]);
  });

  it("Keeps uncertain words within a confident line", () => {
    const d = page(line(100, [["Når", 97], ["vi", 97], ["spiser", 32], ["vores", 45], ["mad,", 97]]));
    expect(texts(d)).toEqual(["Når vi spiser vores mad,"]);
  });

  it("Recovers an uncertain word at the left paragraph margin", () => {
    const d = page(
      line(100, [["Klassen", 96], ["skal", 97], ["på", 97], ["tur", 97]]),
      line(140, [["klassen", 43], ["er", 96], ["på", 97], ["tur", 96], ["i", 97], ["dag", 96]]),
    );
    expect(texts(d)[0]).toContain("klassen er på tur");
  });

  it("Keeps a word that Tesseract returns with a leading space after an illustration", () => {
    const d = page(
      line(100, [["Lille", 96], ["bjørn", 96], ["kan", 96], ["ikke", 96], ["sove.", 96]]),
      line(140, [[" Bjørne-far", 59], ["synger", 96], ["en", 96], ["sang", 95]]),
    );
    expect(texts(d)).toEqual(["Lille bjørn kan ikke sove. Bjørne-far synger en sang"]);
  });

  it("Separates headings and body text with different font sizes", () => {
    const big: OcrLine = line(50, [["Bamse", 97]]);
    big.words[0].bbox.y1 = 110; big.bbox.y1 = 110;   // Twice the height
    const d = page(big, line(130, [["Der", 96], ["var", 97], ["engang", 96], ["en", 97], ["bjørn", 96]]));
    expect(texts(d)).toEqual(["Bamse", "Der var engang en bjørn"]);
  });

  it("Removes duplicate recognized lines", () => {
    const a = line(100, [["Det", 96], ["bliver", 97], ["en", 97], ["lang", 96], ["tur", 97]]);
    const b = line(102, [["Det", 90], ["bliver", 91], ["en", 92], ["lang", 90], ["tur", 91]]);
    expect(texts(page(a, b))).toEqual(["Det bliver en lang tur"]);
  });

  it("Combines multiple recognition passes", () => {
    const run1 = page(line(100, [["Det", 96], ["bliver", 97], ["en", 97], ["lang", 96], ["tur", 97]]));
    const run2 = page(line(300, [["Bjørne-far", 92], ["var", 95], ["en", 96], ["stor", 95], ["bjørn", 94]]));
    expect(parasFromOcr(run1, run2).map((p) => cleanOcr(p.raw))).toEqual(["Det bliver en lang tur", "Bjørne-far var en stor bjørn"]);
  });

  it("Keeps the pass that recognized more of an equally reliable line", () => {
    // Beside an image, the first pass is unsure of the first word; the flattened pass reads it well.
    const unsure = page(line(100, [["Bjørne-far", 14], ["synger", 96], ["en", 96], ["sang", 95]]));
    const sure = page(line(100, [["Bjørne-far", 83], ["synger", 96], ["en", 96], ["sang", 96]]));
    for (const runs of [[unsure, sure], [sure, unsure]]) {
      expect(parasFromOcr(...runs).map((p) => cleanOcr(p.raw))).toEqual(["Bjørne-far synger en sang"]);
    }
  });

  it("Drops picture marks at the end of a line, also when they sit close together", () => {
    // Fur beside the text read as "HV FE N": each mark is close to the next, but none is trusted.
    const l = line(100, [["Han", 96], ["kunne", 96], ["bære", 96], ["et", 96], ["helt", 96], ["hus,", 96], ["HV", 47], ["FE", 0], ["N", 77]]);
    const [hv, , n] = l.words.slice(-3);
    hv.bbox.y0 = 92; hv.bbox.y1 = 152;    // Taller than the line's words
    n.bbox.y1 = 190;
    expect(texts(page(l))).toEqual(["Han kunne bære et helt hus,"]);
  });

  it("Keeps a line that a tall word of the line above reaches into in the other pass", () => {
    // The second pass gives the last word of the first line a box that reaches into the next line.
    const first = line(100, [["Han", 96], ["kunne", 96], ["bære", 96], ["et", 96], ["helt", 96], ["hus,", 96]]);
    first.words[5].bbox.y1 = 160;
    const second = line(140, [["hvis", 96], ["han", 96], ["ville,", 96]], 100);
    const all = parasFromOcr(page(second), page(first)).map((p) => cleanOcr(p.raw)).join(" ");
    expect(all).toContain("Han kunne bære et helt hus,");
    expect(all).toContain("hvis han ville,");
  });

  it("Returns positions for painting over text", () => {
    const [p] = parasFromOcr(page(line(100, [["Det", 96], ["bliver", 97], ["en", 97], ["lang", 96]])));
    expect(p.bbox.y0).toBe(100);
    expect(p.words.length).toBe(4);
    expect(p.lh).toBe(H);
  });
});

describe("Bold text", () => {
  it("Marks bold words with *…* and combines consecutive bold words", () => {
    const l = line(100, [["Der", 95], ["store", 95], ["bjørn", 95], ["sover", 95], ["nu", 95]]);
    l.words[1].bold = true; l.words[2].bold = true; l.words[4].bold = true;
    expect(texts(page(l))).toEqual(["Der *store bjørn* sover *nu*"]);
  });
});

describe("English OCR words", () => {
  it("Keeps contractions and possessives with straight and typographic apostrophes", () => {
    const d = page(line(100, [["We", 97], ["don't", 97], ["like", 97], ["Tom’s", 97], ["raincoat.", 97]]));
    expect(texts(d)).toEqual(["We don't like Tom’s raincoat."]);
  });
});

it("Keeps the English article at the start of a single line", () => {
  for (const article of ["A", "a"]) {
    expect(texts(page(line(100, [[article, 97], ["small", 97], ["brown", 97], ["bear.", 97]]))))
      .toEqual([`${article} small brown bear.`]);
  }
});

it("Keeps English plural possessives and single-quoted words", () => {
  expect(texts(page(line(100, [["The", 97], ["dogs’", 97], ["name", 97], ["is", 97], ["'Lucky'.", 97]]))))
    .toEqual(["The dogs’ name is 'Lucky'."]);
});

describe("Short captions over illustrations", () => {
  it("keeps a printed ellipsis between words in both the text and the cleanup mask", () => {
    const l = line(150, [["Vent", 96], ["…", 88], ["lidt!", 96]]);
    const [para] = parasFromOcr(page(l));
    expect(para.words).toEqual(l.words.map(w => w.bbox));
    expect(para.raw).toBe("Vent … lidt!");
  });

  it("keeps a faint final word when both readings agree beside a reliable short word", () => {
    const a = line(100, [["Op", 96], ["i", 94], ["ly!", 0]]);
    const b = line(100, [["Op", 94], ["i", 91], ["ly!", 15]]);
    const [para] = parasFromOcr(page(a), page(b));
    expect(para.raw).toBe("Op i ly!");
    expect(para.words).toEqual(a.words.map(w => w.bbox));
  });

  it("keeps a short line that both passes read in the same place, including its cleanup boxes", () => {
    const a = line(140, [["»Gul", 55], ["hat!“", 49]]);
    const b = line(141, [["Gul", 47], ["hat!", 67]]);
    b.words.forEach((w, i) => { w.bbox = { ...a.words[i].bbox, y0: 141 }; });
    const paras = parasFromOcr(page(a), page(b));
    expect(paras).toHaveLength(1);
    expect(paras[0].raw).toMatch(/Gul hat!/);
    expect(paras[0].words).toHaveLength(2);
    expect(parasFromOcr(page(a), page(line(400, [["Gul", 47], ["hat!", 67]])))).toEqual([]);
  });

  it("keeps a weak opening word when both readings agree with its neighbour", () => {
    const a = line(50, [["Nej,", 31], ["se", 95], ["op!", 94]]);
    const b = line(51, [["Nej,", 41], ["se", 96], ["op!", 96]]);
    expect(parasFromOcr(page(a), page(b))[0].raw).toBe("Nej, se op!");
  });

  it("keeps a separately recognised margin number out of the caption and its cleanup boxes", () => {
    const a = line(100, [["24", 95], ["Tre", 96], ["små", 96], ["lys.", 96]]);
    for (const w of a.words.slice(1)) { w.bbox.x0 += 42; w.bbox.x1 += 42; }
    const b = { ...a, words: a.words.slice(1) };
    const number = { ...a, words: a.words.slice(0, 1) };
    const [para] = parasFromOcr(page(a), page(number, b));
    expect(para.raw).toBe("Tre små lys.");
    expect(para.words).toHaveLength(3);
  });

  it("separates margin digits across an unusually wide space even when both passes attach them", () => {
    const caption = line(130, [["32", 95], ["Fire", 96], ["grønne", 97], ["pinde.", 96]], 20, 12);
    for (const w of caption.words.slice(1)) { w.bbox.x0 += 42; w.bbox.x1 += 42; }
    const [para] = parasFromOcr(page(caption), page(structuredClone(caption)));
    expect(para.raw).toBe("Fire grønne pinde.");
    expect(para.words).toEqual(caption.words.slice(1).map(w => w.bbox));
    const list = line(130, [["32", 95], ["grønne", 96], ["pinde", 96], ["her.", 96]]);
    expect(parasFromOcr(page(list), page(structuredClone(list)))[0].raw).toBe("32 grønne pinde her.");
  });
});

// A word as Tesseract returns it, with a box for every character ("i" and "l" are narrower).
function charWord(text: string, confidence: number, x0: number, y = 100): OcrWord {
  let x = x0;
  const symbols = [...text].map(c => {
    const w = /[il]/.test(c) ? 6 : 15, y0 = /[-–—]/.test(c) ? y + 14 : y;
    const s = { text: c, bbox: { x0: x, y0, x1: x + w, y1: /[-–—]/.test(c) ? y + 17 : y + H } };
    x += w + 2;
    return s;
  });
  return { text, confidence, symbols, bbox: { x0, y0: y, x1: x - 2, y1: y + H } };
}
const lineOf = (...words: OcrWord[]): OcrLine => ({
  text: words.map(w => w.text).join(" "), words,
  bbox: { x0: words[0].bbox.x0, y0: words[0].bbox.y0, x1: words[words.length - 1].bbox.x1, y1: words[0].bbox.y1 },
});

describe("Words joined by printed dashes", () => {
  it("keeps the words of a list that two readings return as one word, each with other dashes", () => {
    const a = lineOf(charWord("sol—hus—båd-—is", 35, 100)), b = lineOf(charWord("sol—hus—-båd—is", 22, 100));
    expect(parasFromOcr(page(a), page(b)).map(p => p.raw)).toEqual(["sol — hus — båd — is"]);
  });

  it("paints over every word and dash of such a list at the full height of the line", () => {
    const word = charWord("sol—hus—båd", 35, 100), at = word.symbols!.map(s => s.bbox);
    const [para] = parasFromOcr(page(lineOf(word)), page(lineOf(charWord("sol—hus—båd", 30, 100))));
    const box = (from: number, to: number) => ({ x0: at[from].x0, y0: 100, x1: at[to].x1, y1: 100 + H });
    expect(para.words).toEqual([box(0, 2), box(3, 3), box(4, 6), box(7, 7), box(8, 10)]);
  });

  it("drops a joined word that no other reading supports, also beside a sure word", () => {
    const noise = (text: string, confidence: number) => page(lineOf(charWord("Solen", 96, 100), charWord(text, confidence, 200), charWord("skinner", 96, 300)));
    for (const confidence of [0, 92]) {
      expect(texts(noise("xx—yy", confidence))).toEqual(["Solen skinner"]);
      expect(parasFromOcr(noise("xx—yy", confidence), noise("vk—jw", confidence)).map(p => p.raw)).toEqual(["Solen skinner"]);
    }
    expect(parasFromOcr(page(lineOf(charWord("sol—hus—båd", 92, 100))))).toEqual([]);
    // Two readings agree on the first part and its neighbour, but not on what follows the dash.
    const half = (text: string) => page(lineOf(charWord("Solen", 96, 100), charWord(text, 50, 200), charWord("skinner", 96, 300)));
    expect(parasFromOcr(half("xx—yy"), half("xx—jw")).map(p => p.raw)).toEqual(["Solen skinner"]);
  });

  it("admits only words that another reading has side by side as well", () => {
    const between = (text: string, confidence: number) => page(lineOf(charWord("Solen", 96, 100), charWord(text, confidence, 190), charWord("skinner", 96, 300)));
    const raws = (...runs: OcrData[]) => parasFromOcr(...runs).map(p => p.raw);
    // Every part has a neighbour that two readings agree on, but no two readings have the same pair.
    expect(raws(between("xx—yy", 50), between("xx—zz", 50), between("zz—yy", 50))).toEqual(["Solen skinner"]);
    expect(raws(between("xx—yy", 0), between("xx—zz", 0), between("zz—yy", 0))).toEqual(["Solen skinner"]);
    expect(raws(page(lineOf(charWord("sol—hus—%%", 40, 100))), page(lineOf(charWord("sol—hus—$$", 40, 100))))).toEqual(["sol — hus"]);
  });

  it("does not let marks that were not admitted confirm others", () => {
    const between = (text: string) => page(lineOf(charWord("Solen", 96, 100), charWord(text, 0, 190), charWord("skinner", 96, 300)));
    const runs = [between("xx—yy"), between("xx—zz"), between("zz—yy"), between("xx—")];
    for (const i of runs.keys()) expect(parasFromOcr(...runs.slice(i), ...runs.slice(0, i)).map(p => p.raw)).toEqual(["Solen skinner"]);
  });

  it("drops a mark with a dash at its edge between sure words", () => {
    expect(texts(page(lineOf(charWord("Solen", 96, 100), charWord("xx—", 0, 190), charWord("skinner", 96, 260))))).toEqual(["Solen skinner"]);
  });

  it("leaves hyphens inside words alone, also in a list with dashes", () => {
    const list = () => page(lineOf(charWord("U-Bahn—sko-le", 40, 100)));
    expect(parasFromOcr(list(), list()).map(p => p.raw)).toEqual(["U-Bahn — sko-le"]);
    expect(texts(page(line(100, [["Lille-by", 95], ["skole", 95]])))).toEqual(["Lille-by skole"]);
  });

  it("splits a word whose syllable marks were put back after the recognition", () => {
    const list = () => { const w = charWord("skole—hus", 40, 100); w.text = "sko-le—hus"; return page(lineOf(w)); };
    expect(parasFromOcr(list(), list()).map(p => p.raw)).toEqual(["sko-le — hus"]);
  });

  it("does not split a word whose characters do not match its text", () => {
    const list = (symbols: string) => page(lineOf({ ...charWord(symbols, 40, 100), text: "kat—hund" }));
    expect(parasFromOcr(list("k—athund"), list("k—athund"))).toEqual([]);
    expect(parasFromOcr(list("kat—"), list("kat—"))).toEqual([]);
  });

  it("keeps a word with a dash printed at its edge that two readings agree on", () => {
    const words = (confidence: number) => page(lineOf(charWord("—Vent!", confidence, 100), charWord("Hvem", 96, 210), charWord("er", 96, 300), charWord("det—", confidence, 345)));
    expect(parasFromOcr(words(90), words(70)).map(p => p.raw)).toEqual(["—Vent! Hvem er det—"]);
    expect(texts(words(90))).toEqual(["Hvem er"]);
  });
});

describe("Short labels with a number", () => {
  const label = (word: string, number: string, w = 88, n = 93, y = 100) => page(line(y, [[word, w], [number, n]]));
  const raws = (...runs: OcrData[]) => parasFromOcr(...runs).map(p => p.raw);

  it("keeps a word of three letters and a number that two readings agree on", () => {
    const paras = parasFromOcr(label("TOG", "2"), label("TOG", "2", 93, 89));
    expect(paras.map(p => p.raw)).toEqual(["TOG 2"]);
    expect(paras[0].words).toHaveLength(2);
  });

  it("drops a label that only one reading has, or that the readings give differently", () => {
    expect(raws(label("TOG", "2"))).toEqual([]);
    expect(raws(label("TOG", "2"), label("TOG", "3"))).toEqual([]);
    expect(raws(label("TOG", "2"), label("TOG", "2", 88, 93, 400))).toEqual([]);
  });

  it("drops marks of a picture that look like a label: uncertain or only one letter", () => {
    expect(raws(label("TOG", "2"), label("TOG", "2", 84))).toEqual([]);
    expect(raws(label("TOG", "2"), label("TOG", "2", 88, 84))).toEqual([]);
    expect(raws(label("X", "7"), label("X", "7"))).toEqual([]);
  });

  it("does not take a page number beside a short word for its label", () => {
    const alone = page(lineOf(label("TOG", "8").blocks![0].paragraphs![0].lines![0].words[1]));
    expect(raws(label("TOG", "8"), label("TOG", "8"), alone)).toEqual([]);
    expect(raws(alone, label("TOG", "8"), label("TOG", "8"))).toEqual([]);
  });
});

describe("The same line with a word read differently", () => {
  const cat = (word: string, confidence: number) => page(line(100, [["Den", 96], [word, confidence], ["sover.", 96]]));
  const raws = (...runs: OcrData[]) => parasFromOcr(...runs).map(p => p.raw);

  it("takes the surer version of an uncertain word, whichever reading comes first", () => {
    expect(raws(cat("kal", 45), cat("kat", 80))).toEqual(["Den kat sover."]);
    expect(raws(cat("kat", 80), cat("kal", 45))).toEqual(["Den kat sover."]);
  });

  it("takes the version another reading confirms before a surer one that stands alone", () => {
    expect(raws(cat("kal", 88), cat("kat", 80), cat("kat", 78))).toEqual(["Den kat sover."]);
    expect(raws(cat("kat", 60), cat("kat", 58), cat("kal", 88))).toEqual(["Den kat sover."]);
  });

  it("keeps the first version while no other one is fairly sure", () => {
    expect(raws(cat("kat", 50), cat("kal", 60))).toEqual(["Den kat sover."]);
    expect(raws(cat("kat", 80), cat("kal", 88))).toEqual(["Den kat sover."]);
  });

  it("does not touch a word that differs only in its syllable marks, nor its place", () => {
    const first = page(line(100, [["Min", 96], ["sko-le", 60], ["er", 96], ["her.", 96]]));
    const second = page(line(102, [["Min", 96], ["skole.", 85], ["er", 96], ["her.", 96]]));
    const [para] = parasFromOcr(first, second);
    expect(para.raw).toBe("Min sko-le er her.");
    expect(para.words).toEqual(parasFromOcr(first)[0].words);
  });

  it("paints over the version of the word that it shows", () => {
    const second = cat("kat", 80), word = second.blocks![0].paragraphs![0].lines![0].words[1];
    word.bbox = { ...word.bbox, x1: word.bbox.x1 + 4 };
    expect(parasFromOcr(cat("kal", 45), second)[0].words[1]).toEqual(word.bbox);
  });

  // Words with their own horizontal ranges: [text, confidence, x0, x1].
  const placed = (...words: [string, number, number, number][]) => page(lineOf(...words.map(([text, confidence, x0, x1]) => ({ text, confidence, bbox: { x0, y0: 100, x1, y1: 130 } }))));

  it("neither repeats nor loses a word when the readings part the words differently", () => {
    const apart = (sure: number, other: number) => placed(["One", 96, 10, 40], ["black", sure, 60, 110], ["bird", other, 110, 150], ["sings.", 96, 160, 220]);
    const joined = (sure: number) => placed(["One", 96, 10, 40], ["blackbird", sure, 60, 150], ["sings", 96, 160, 210], [".", 90, 210, 220]);
    expect(raws(apart(45, 96), joined(80))).toEqual(["One black bird sings."]);
    expect(raws(joined(45), apart(80, 80))).toEqual(["One blackbird sings ."]);
  });

  it("minds words at the edge of a line that are not shown, in both readings", () => {
    const above = lineOf({ text: "We", confidence: 96, bbox: { x0: 10, y0: 60, x1: 45, y1: 90 } }, { text: "found", confidence: 96, bbox: { x0: 55, y0: 60, x1: 120, y1: 90 } });
    const first = (d: OcrData) => d.blocks![0].paragraphs![0].lines![0];
    const apart = page(above, first(placed(["a", 45, 10, 24], ["round", 80, 32, 104], ["red", 96, 115, 157], ["ball.", 96, 170, 230])));
    const around = (sure: number) => page(above, first(placed(["around", sure, 10, 104], ["red", 80, 115, 157], ["ball.", 96, 170, 230])));
    expect(raws(apart, around(82), around(80), around(79))).toEqual(["We found\na round red ball."]);

    const whole = placed(["See", 96, 10, 46], ["the", 96, 55, 90], ["butterfly", 45, 100, 220]);
    const cutOff = (sure: number, end: string) => placed(["See", 96, 10, 46], ["the", 80, 55, 90], ["butter", sure, 100, 181], [end, 30, 185, 220]);
    expect(raws(whole, cutOff(80, "fly"), cutOff(81, "fiy"), cutOff(82, "fty"))).toEqual(["See the butterfly"]);
  });

  it("does not take a mark for a word", () => {
    expect(raws(placed(["We", 96, 10, 40], ["walk", 45, 50, 90], ["home", 96, 100, 150]), placed(["We", 96, 10, 40], ["—", 90, 50, 90], ["home", 80, 100, 150]))).toEqual(["We walk home"]);
  });

  it("never exchanges a word that is sure itself", () => {
    expect(raws(cat("kande", 90), cat("kannde", 85), cat("kannde", 80))).toEqual(["Den kande sover."]);
  });

  it("takes the best of several versions, in any order", () => {
    const weak = (word: string, confidence: number) => page(line(100, [["Den", 80], [word, confidence], ["sover.", 96]]));
    expect(raws(cat("kal", 45), weak("kap", 80), weak("kat", 85))).toEqual(["Den kat sover."]);
    expect(raws(cat("kal", 45), weak("kat", 85), weak("kap", 80))).toEqual(["Den kat sover."]);
    // A surer reading of the same word speaks for the word that is there.
    expect(raws(cat("kat", 45), weak("kap", 80), weak("kat", 85))).toEqual(["Den kat sover."]);
    expect(raws(cat("kal", 45), weak("kap", 80), weak("kat", 80))).toEqual(raws(cat("kal", 45), weak("kat", 80), weak("kap", 80)));
  });

  it("still prefers the reading of the line with more sure words", () => {
    const poor = page(line(100, [["Den", 60], ["kal", 45], ["sover.", 96]]));
    expect(raws(poor, cat("kat", 80))).toEqual(["Den kat sover."]);
    expect(raws(poor, cat("kaf", 50))).toEqual(["Den kaf sover."]);
  });
});

describe("which lines belong together, and in which order they are read", () => {
  // As printed: letters without a part above are lower, and some reach below the line.
  const printed = (foot: number, text: string, x0 = 100, size = 30): OcrLine => {
    let x = x0;
    const words = text.split(" ").map((t): OcrWord => {
      const top = foot - size * (/[^acegmnopqrsuvwxyzæø.,:!-]/.test(t) ? 1 : 0.66), w = t.length * size / 2;
      const word = { text: t, confidence: 97, bbox: { x0: x, y0: top, x1: x + w, y1: foot + (/[gjpqy]/.test(t) ? 0.3 * size : 0) } };
      x += w + size / 2;
      return word;
    });
    const { y0, y1 } = words.reduce((a, { bbox: b }) => ({ y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }), { y0: foot, y1: foot });
    return { text, words, bbox: { x0, y0, x1: x - size / 2, y1 } };
  };

  it("keeps a paragraph together whichever letters its lines have", () => {
    expect(texts(page(printed(130, "Jeg kigger på dyr"), printed(188, "en ræv er sur"), printed(246, "og dyb gyngende jungle"))))
      .toEqual(["Jeg kigger på dyr en ræv er sur og dyb gyngende jungle"]);
  });
  it("starts a new paragraph after a wider space, and with another size", () => {
    expect(texts(page(printed(130, "Den kat sov"), printed(210, "Den hund løb")))).toEqual(["Den kat sov", "Den hund løb"]);
    expect(texts(page(printed(130, "Den kat sov", 100, 45), printed(180, "Den hund løb")))).toEqual(["Den kat sov", "Den hund løb"]);
  });
  it("measures the space where one line is above the other: a line may slope", () => {
    const slope = printed(130, "Den kat sov hele dagen og hele natten med");
    slope.words.forEach((w) => { const up = (w.bbox.x0 - 100) * 0.06; w.bbox.y0 -= up; w.bbox.y1 -= up; });
    expect(texts(page(slope, printed(188, "sin hale")))).toEqual(["Den kat sov hele dagen og hele natten med sin hale"]);
  });
  it("reads what stands beside each other from left to right, also when the right one begins higher", () => {
    expect(texts(page(printed(128, "Her er hun", 900), printed(132, "Her er han", 100), printed(400, "Til sidst", 100)))).toEqual(["Her er han", "Her er hun", "Til sidst"]);
  });
  it("joins the name in a play with what is said far to the right of it", () => {
    expect(texts(page(printed(132, "Katten:", 100), printed(130, "Kom med hjem", 310), printed(188, "nu med det samme", 310), printed(330, "Hunden:", 100), printed(328, "Nej tak", 310))))
      .toEqual(["Katten: Kom med hjem nu med det samme", "Hunden: Nej tak"]);
  });
  it("does not join other words, or a name with something on the far side of the page", () => {
    expect(texts(page(printed(130, "Katten", 100), printed(130, "Kom med", 310)))).toEqual(["Katten", "Kom med"]);
    expect(texts(page(printed(130, "Katten:", 100), printed(130, "Kom med", 600)))).toEqual(["Katten:", "Kom med"]);
  });
});
