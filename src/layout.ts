// Extract real text lines and groups from Tesseract OCR results for a book page.
//
// Children’s books contain many illustrations. Tesseract often mistakes shading and lines for letters
// and appends these "words" to real lines. Real words usually receive high
// confidence (80–97%), while image noise receives low confidence. The filter uses this distinction.

import type { Box, OcrData, OcrLine, OcrWord, Para } from "./types";

const LETTER = /\p{L}/u;
const NUMBER = /^\d+$/;
const ONLY_SIGNS = /^[\d.…,:;!?»«"'„“”()\-–—]+$/u;

const letters = (t: string): number => (t.match(/\p{L}/gu) || []).length;
// Does this look like a word (letters, syllable separators, punctuation at the edges)?
const WORDLIKE = /^[»«"'‘’„“(]*\p{L}[\p{L}·.\-‐]*(?:['’]\p{L}[\p{L}·.\-‐]*)*[.,:;!?»«"'‘’“”)]*$/u;
// Inside a reliable line, word-like text is enough. Numbers/punctuation (e.g. “1.”) need 60% confidence.
const usable = (w: OcrWord): boolean => !!w.text && (WORDLIKE.test(w.text) || (ONLY_SIGNS.test(w.text) && w.confidence >= 60));
// Reliable words establish that a line fragment contains real text.
const strong = (w: OcrWord): boolean => letters(w.text) >= 2 && w.confidence >= 90 && WORDLIKE.test(w.text);
/** How many words of a reading are certainly text: tells a good reading of a page from a bad one. */
export const reliableWords = (data: OcrData): number =>
  (data.blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p => (p.lines || []).flatMap(l => l.words || [])))
    .filter(w => strong({ ...w, text: (w.text || "").trim() })).length;
// At the edge of a line fragment, a word needs reasonable confidence (slightly lower on the right).
const edgeOk = (w: OcrWord, min: number): boolean => w.confidence >= min && (letters(w.text) >= 2 || (ONLY_SIGNS.test(w.text) && w.confidence >= 85) || /^[AaIiÅåØøÆæ][.,:;!?]?$/.test(w.text));

const union = (bs: Box[]): Box => ({
  x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)),
  x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)),
});

/** A line fragment (part of an OCR line), before and after finalization. */
interface RawUnit { ws: OcrWord[]; pre: OcrWord[]; h: number; extra: OcrWord[]; /** every word read in the line, shown or not */ read: Box[] }
interface Unit extends RawUnit { bbox: Box; words: Box[]; text: string }
/** How large a line is printed and where it stands, whichever letters it happens to have. */
interface Print { size: number; top: number; base: number }

interface Agreement {
  words: Set<Box>;
  /** The word that follows, where another reading has the same two words side by side. */
  next: Map<Box, Box>;
  separateNumbers: Set<Box>;
}

function samePlace(a: Box, b: Box): boolean {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 && w * h > 0.5 * Math.max((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
}

// Tesseract often returns words with only a dash between them (“sol—hus—båd”) as one word. Cut it at
// its dashes: each part gets the width of its own characters and the height of the whole word, so
// that the old print is painted over completely. Hyphens belong to their word (“Lille-by”, “sko-le”),
// except where one was read as part of a dash (“—-”).
function splitAtDashes(w: OcrWord): OcrWord[] {
  const text = (w.text || "").trim();
  if (!/\p{L}[-–—]*[–—].*\p{L}/u.test(text)) return [w];
  const symbols = (w.symbols || []).filter((s) => s.text.trim()), bare = (t: string) => t.replace(/-/g, "");
  const split: OcrWord[] = [];
  for (const part of text.split(/([-–—]*[–—][-–—]*)/).filter(Boolean)) {
    const own: Box[] = [];
    // Syllable marks put back from the image (src/sylmarks.ts) are in the text only.
    for (let read = ""; read !== part && !(LETTER.test(part) && bare(read) === bare(part));) {
      const s = symbols.shift();
      if (!s) return [w];
      read += s.text; own.push(s.bbox);
    }
    split.push({ ...w, text: LETTER.test(part) ? part : bare(part), symbols: undefined, bbox: { ...union(own), y0: w.bbox.y0, y1: w.bbox.y1 } });
  }
  return split;
}

// The readings of a page sometimes give the same short caption middling confidence. Independent
// readings of the same adjacent words in the same positions are evidence for the line.
function compareReadings(runs: OcrLine[][]): Agreement {
  const agreement: Agreement = { words: new Set(), next: new Map(), separateNumbers: new Set() };
  if (runs.length < 2) return agreement;
  const pairs = new Map<string, { run: number; left: Box; right: Box }[]>();
  const numbers = new Map<string, { run: number; box: Box }[]>();
  runs.forEach((lines, run) => {
    for (const { words: ws = [] } of lines) if (ws.length === 1 && NUMBER.test((ws[0].text || "").trim())) {
      const key = ws[0].text.trim();
      numbers.set(key, [...numbers.get(key) ?? [], { run, box: ws[0].bbox }]);
    }
  });
  // Another reading has the number in a line of its own: a page number, for example.
  const alone = (w: OcrWord, run: number): boolean => !!numbers.get(w.text.trim())?.some(n => n.run !== run && samePlace(w.bbox, n.box));
  runs.forEach((lines, run) => {
    for (const line of lines) {
      const ws = line.words || [];
      const spoken = ws.filter(w => !/^\s*[-–—]+$/.test(w.text || ""));   // A dash between two words does not part them.
      for (let i = 1; i < spoken.length; i++) {
        const a = spoken[i - 1], b = spoken[i];
        const words = [a, b].map(w => (w.text || "").trim().replace(/^[–—]+|[–—]+$/g, ""));   // “then—” is a word, too.
        // A label such as “Step 2” counts like two words, but both readings have to be fairly sure of all of it.
        const label = ws.length === 2 && WORDLIKE.test(words[0]) && NUMBER.test(words[1]) && Math.min(a.confidence, b.confidence) >= 85 && !alone(b, run);
        if (!label && !words.every(t => WORDLIKE.test(t))) continue;
        const anchored = Math.max(a.confidence, b.confidence) >= 85;
        if (!anchored && Math.min(a.confidence, b.confidence) < 20) continue;
        if (letters(words.join("")) < (anchored ? 3 : 4)) continue;
        if (b.bbox.x0 - a.bbox.x1 > 1.5 * Math.max(a.bbox.y1 - a.bbox.y0, b.bbox.y1 - b.bbox.y0)) continue;
        const key = words.map(t => t.toLowerCase().replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "")).join(" ");
        const matches = pairs.get(key) ?? [];
        for (const m of matches) if (m.run !== run && samePlace(a.bbox, m.left) && samePlace(b.bbox, m.right)) {
          for (const box of [a.bbox, b.bbox, m.left, m.right]) agreement.words.add(box);
          agreement.next.set(a.bbox, b.bbox).set(m.left, m.right);
        }
        matches.push({ run, left: a.bbox, right: b.bbox });
        pairs.set(key, matches);
      }
    }
  });
  runs.forEach((lines, run) => {
    for (const line of lines) {
      const ws = (line.words || []).filter(w => /[\p{L}\d]/u.test(w.text || ""));
      const gaps = ws.slice(1).flatMap((w, i) => agreement.words.has(w.bbox) && agreement.words.has(ws[i].bbox)
        ? [w.bbox.x0 - ws[i].bbox.x1] : []).sort((a, b) => a - b);
      const spacing = gaps.length >= 2 ? gaps[gaps.length >> 1] : Infinity;
      if (ws.length < 2) continue;
      for (const i of [0, ws.length - 1]) {
        const w = ws[i];
        if (!NUMBER.test(w.text.trim())) continue;
        const gap = i === 0 ? ws[1].bbox.x0 - w.bbox.x1 : w.bbox.x0 - ws[i - 1].bbox.x1;
        // Even several readings can attach a folio to the outer end of a caption.
        if (gap > 3 * spacing || alone(w, run)) {
          agreement.separateNumbers.add(w.bbox);
        }
      }
    }
  });
  return agreement;
}

// Split an OCR line at large gaps between words (e.g. text on the left, an image on the right),
// keeping only fragments that look like real text. `read`: all words of the line, also those left out.
function lineUnits(line: OcrLine, read: Box[], agreement: Agreement): RawUnit[] {
  // With preserve_interword_spaces, Tesseract puts the spaces of a wide gap (e.g. after an image)
  // into the next word (“ Bjørne-far”), which would then no longer look like a word.
  const words = (line.words || []).map((w) => ({ ...w, text: (w.text || "").trim() })).filter((w) => w.text);
  const hs = words.filter(strong).map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
  const h = hs[hs.length >> 1] || line.bbox.y1 - line.bbox.y0;
  // 1. Split at large gaps (beginner readers have wide word spacing; images are farther away)
  const parts: OcrWord[][] = [];
  let cur: OcrWord[] = [];
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const byNumber = agreement.separateNumbers.has(w.bbox) || (prev && agreement.separateNumbers.has(prev.bbox));
    if (prev && w.bbox.x0 - prev.bbox.x1 > (byNumber ? 1.4 : 2.6) * h) { parts.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) parts.push(cur);
  // 2. Keep fragments with reliable words, remove unusable content, trim uncertain edge words.
  //    Retain trimmed word-like fragments on the left: if they align with the left margin
  //    of the paragraph, they belong to it (words beside images often receive low confidence).
  const units: RawUnit[] = [];
  for (const part of parts) {
    if (!part.some(w => strong(w) || agreement.words.has(w.bbox))) continue;
    const ws = part.filter((w) => usable(w) || agreement.words.has(w.bbox));
    const pre: OcrWord[] = [];
    while (ws.length && !edgeOk(ws[0], 75) && !agreement.words.has(ws[0].bbox)) pre.push(ws.shift()!);
    // On the right, an uncertain word may stay if it continues the text: word-like, as tall as the
    // line's words, and close to a word that stays itself. Marks in a picture beside the line can
    // sit close to each other, but none of them is trusted.
    const stays: boolean[] = [];
    ws.forEach((b, i) => {
      const a = ws[i - 1];
      stays.push(edgeOk(b, 55) || agreement.words.has(b.bbox) || (!!a && stays[i - 1] && WORDLIKE.test(b.text) && b.confidence >= 40 &&
        b.bbox.x0 - a.bbox.x1 < 1.2 * h && b.bbox.y1 - b.bbox.y0 <= 1.5 * h));
    });
    while (ws.length && !stays[ws.length - 1]) ws.pop();
    if (!ws.length) continue;
    // Paint over nearby fragments (e.g. an uncertain word ending) without displaying them
    const i0 = part.indexOf(ws[0]), i1 = part.indexOf(ws[ws.length - 1]);
    const extra: OcrWord[] = [];
    for (let i = i1 + 1; i < part.length && part[i].bbox.x0 - part[i - 1].bbox.x1 < 1.0 * h; i++) extra.push(part[i]);
    for (let i = i0 - 1; i >= 0 && part[i + 1].bbox.x0 - part[i].bbox.x1 < 1.0 * h && !pre.includes(part[i]); i--) extra.push(part[i]);
    units.push({ ws, pre: pre.filter((w) => WORDLIKE.test(w.text)), h, extra, read });
  }
  return units;
}

// A word's box is as tall as its letters: “siger Ole,” is much taller than “er en” in the same print.
// The print is measured as if every word had a tall letter and none below the line; the shares are
// those of common book typefaces.
const BELOW = 0.3, LOW = 0.66;
/** Lines of one paragraph are closer than this, from the foot of one to the head of the next, in sizes of their print. */
const NEXT_LINE = 1.15;
function printOf(ws: OcrWord[]): Print {
  const middle = (ns: number[]): number => ns.sort((a, b) => a - b)[ns.length >> 1];
  const sure = ws.filter(strong), all = (sure.length ? sure : ws).map(({ text, bbox: b }) => {
    const below = /[gjpqyç]/.test(text) ? BELOW : 0, above = /[^acegmnopqrsuvwxyzæøöäü.,:;!?…»«\-–—·]/.test(text) ? 1 : LOW;
    const size = (b.y1 - b.y0) / (above + below);
    return { size, base: b.y1 - below * size };
  });
  const size = middle(all.map(w => w.size)), base = middle(all.map(w => w.base));
  return { size, base, top: base - size };
}

/** Join words into text; mark bold words, including consecutive ones, as *…*. */
function boldText(ws: OcrWord[]): string {
  const out: string[] = [];
  ws.forEach((w, i) => {
    const open = w.bold && !ws[i - 1]?.bold, close = w.bold && !ws[i + 1]?.bold;
    out.push((open ? "*" : "") + w.text + (close ? "*" : ""));
  });
  return out.join(" ");
}
const finishUnit = (u: RawUnit): Unit => ({ ...u, bbox: union(u.ws.map((w) => w.bbox)), words: [...u.ws, ...(u.extra || [])].map((w) => w.bbox), text: boldText(u.ws) });

// Restore trimmed left-hand words if they start at the group’s shared left margin.
function rescueLeft(group: Unit[]): Unit[] {
  const xs = group.map((u) => u.bbox.x0).sort((a, b) => a - b);
  const margin = xs[(xs.length - 1) >> 1]; // for an even count, use the smaller of the two middle values
  return group.map((u) => {
    if (!u.pre.length) return u;
    for (let i = 0; i < u.pre.length; i++) {
      if (Math.abs(u.pre[i].bbox.x0 - margin) < 0.8 * u.h) return finishUnit({ ...u, ws: [...u.pre.slice(i), ...u.ws], pre: [] });
    }
    return u;
  });
}

// Group lines into paragraphs: vertically adjacent, similar in size, overlapping, without a large gap.
function groupUnits(units: Unit[]): Unit[][] {
  const groups: Unit[][] = [];
  for (const u of inReadingOrder(units)) {
    const target = [...groups].reverse().find((g) => follows(u, g[g.length - 1]));
    if (target) target.push(u); else groups.push([u]);
  }
  return groups;
}

function follows(u: Unit, last: Unit): boolean {
  if (u.bbox.y0 <= last.bbox.y0 || Math.min(u.bbox.x1, last.bbox.x1) <= Math.max(u.bbox.x0, last.bbox.x0)) return false;
  // Lines are seldom quite level: their distance counts where one is above the other.
  const beside = (a: Unit, b: Unit): Print => {
    const ws = a.ws.filter((w) => w.bbox.x1 > b.bbox.x0 && w.bbox.x0 < b.bbox.x1);
    return printOf(ws.length ? ws : a.ws);
  };
  const a = printOf(last.ws).size, b = printOf(u.ws).size, size = Math.max(a, b), gap = beside(u, last).top - beside(last, u).base;
  return size / Math.min(a, b) < 1.35 && gap > -0.5 * size && gap < NEXT_LINE * size;
}

// From top to bottom, and from left to right what stands beside each other: its boxes seldom begin
// at exactly the same height.
function inReadingOrder(units: Unit[]): Unit[] {
  const middle = ({ bbox: b }: Unit): number => (b.y0 + b.y1) / 2, rows: Unit[][] = [];
  for (const u of [...units].sort((a, b) => middle(a) - middle(b))) {
    const row = rows.at(-1);
    // Its first line decides, so that a row cannot grow down the page.
    if (row && middle(u) < row[0].bbox.y1 && middle(row[0]) > u.bbox.y0 && row.every((v) => v.bbox.x1 <= u.bbox.x0 || v.bbox.x0 >= u.bbox.x1)) row.push(u);
    else rows.push([u]);
  }
  return rows.flatMap((row) => joinNames(row.sort((a, b) => a.bbox.x0 - b.bbox.x0)));
}

// In a play, what somebody says can stand far to the right of the name (“Kongen:     Væk mig”), but
// it is still one line.
function joinNames(row: Unit[]): Unit[] {
  const out: Unit[] = [];
  for (const u of row) {
    const name = out.at(-1), h = name && Math.max(name.h, u.h);
    if (name && h && name.ws.length === 1 && /^\p{L}{2,}:$/u.test(name.ws[0].text) && u.bbox.x0 - name.bbox.x1 < 5 * h)
      out[out.length - 1] = finishUnit({ ...u, ws: [...name.ws, ...u.ws], extra: [...name.extra, ...u.extra], pre: name.pre });
    else out.push(u);
  }
  return out;
}

// Clean up OCR text. Line breaks within a paragraph become spaces.
// Option bookSyllables: some beginner readers split difficult words into syllables (“sko-le”,
// “mor·gen·en”). Hyphens/middle dots between letters then become our syllable separator “·”.
// Without this option, ordinary hyphens remain (“Lille-by”), and a hyphen at the
// end of a line is removed as usual (“Wör-\nter” → “Wörter”).
export function cleanOcr(raw: string, { bookSyllables = false }: { bookSyllables?: boolean } = {}): string {
  let t = raw.replace(/\r/g, "").replace(/[|]/g, "I");
  if (bookSyllables) {
    t = t
      .replace(/(\p{L})[-‐‑¬·•]\s*\n\s*(\p{Ll})/gu, "$1·$2")
      .replace(/(\p{L})[-‐‑·•](?=\p{L})/gu, "$1·")
      .replace(/(\p{Ll})\.(?=\p{Ll})/gu, "$1·");
  } else {
    t = t
      .replace(/(\p{Ll})[-‐‑¬]\s*\n\s*(\p{Ll})/gu, "$1$2")
      .replace(/(\p{L})[‐‑](?=\p{L})/gu, "$1-");
  }
  return t
    .split(/\n\s*\n+/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim())
    .filter((p) => p.length > 0 && LETTER.test(p))
    .join("\n\n");
}

// The kept version of a line, with single words from the others. A word that is neither sure nor
// confirmed by another reading gives way to the best one in its place, if that is fairly sure (as at
// the start of a line) and either confirmed or up against an uncertain word. Only words that both
// readings part alike from all neighbours, shown or not, are exchanged: none is repeated or lost, and
// the page keeps its order. Marks alone (“sko-le”, “skole.”) are no different word.
function betterWords(line: Unit, others: Unit[], agreement: Agreement): Unit {
  const plain = (w: OcrWord): string => w.text.toLowerCase().replace(/[^\p{L}\d]/gu, "");
  const confirmed = (w: OcrWord): boolean => agreement.words.has(w.bbox), fairlySure = (w: OcrWord): boolean => edgeOk(w, 75);
  // Does b reach into no word that was read in the other line, except its counterpart?
  const apart = (b: Box, counterpart: Box, read: Box[]): boolean => read.every((v) => v === counterpart || v.x1 <= b.x0 || v.x0 >= b.x1);
  const versions = others.filter((o) => o.ws.length === line.ws.length);
  const ws = line.ws.map((w, i) => {
    if (strong(w) || confirmed(w)) return w;
    const [best] = versions.filter((o) => WORDLIKE.test(o.ws[i].text) && samePlace(w.bbox, o.ws[i].bbox) && apart(o.ws[i].bbox, w.bbox, line.read) && apart(w.bbox, o.ws[i].bbox, o.read))
      .map((o) => o.ws[i]).sort((a, b) => Number(confirmed(b)) - Number(confirmed(a)) || b.confidence - a.confidence || a.text.localeCompare(b.text));
    return best && plain(best) !== plain(w) && fairlySure(best) && (confirmed(best) || !fairlySure(w)) ? best : w;
  });
  return finishUnit({ ...line, ws });
}

// For tilted page photos, Tesseract sometimes returns the same line twice (as two
// overlapping lines). Keep the one with more reliable words; if equal, the one that kept more
// words (beside an image, one pass may drop an uncertain word that the other reads well).
// A line read twice (in several readings, or twice in one) shares its words with the other reading;
// keep the more reliable one. A line that another line's box only reaches into (a tall word, a
// mark in a picture) is a line of its own.
// Where the dropped line has another word in the same place, that word can still be the right one.
function dedupe(units: Unit[], agreement: Agreement): Unit[] {
  const area = (b: Box): number => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
  const overlap = (a: Box, b: Box): boolean => {
    const i = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) };
    return area(i) > 0.5 * Math.min(area(a), area(b));
  };
  const shared = (u: Unit, k: Unit): boolean => 2 * u.ws.filter((w) => k.ws.some((v) => overlap(w.bbox, v.bbox))).length >= u.ws.length;
  const score = (u: Unit): number => u.ws.filter(strong).length;
  const kept: Unit[][] = [];   // Each line with its other versions.
  for (const u of [...units].sort((a, b) => score(b) - score(a) || b.ws.length - a.ws.length)) {
    const same = kept.find(([k]) => overlap(u.bbox, k.bbox) && shared(u, k));
    if (same) same.push(u); else kept.push([u]);
  }
  return kept.map(([line, ...others]) => betterWords(line, others, agreement));
}

// Result: text groups with positions, line and word areas (for painting over), and text.
// The caller sets g.text using cleanOcr(g.raw, options), so settings work without rerunning OCR.
// Multiple OCR runs (e.g. the original image and one with a normalized background) can be
// combined: overlapping lines are merged, keeping the more reliable one.
export function parasFromOcr(...runs: OcrData[]): Para[] {
  const lines = runs.map(data => (data.blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p => p.lines || [])));
  const parts = new Map(lines.flat().flatMap(l => (l.words || []).map(w => [w, splitAtDashes(w)])));
  const cut = (line: OcrLine, how: (w: OcrWord) => OcrWord[]): OcrLine => ({ ...line, words: (line.words || []).flatMap(how) });
  const cutAll = (line: OcrLine): OcrLine => cut(line, w => parts.get(w)!);
  // Strokes in a picture are also read as letters with dashes. Of the words cut apart, only those count
  // that another reading has side by side as well, with the dash between them. If there are none, the
  // word stays as it was read, and its parts confirm nothing else.
  const { next } = compareReadings(lines.map(run => run.map(cutAll)));
  const admitted = (w: OcrWord): OcrWord[] => {
    const cutUp = parts.get(w)!, said = cutUp.filter(p => LETTER.test(p.text));
    const kept = new Set(said.flatMap((p, i) => i > 0 && next.get(said[i - 1].bbox) === p.bbox ? [said[i - 1], p] : []));
    if (!kept.size) return [w];
    return cutUp.flatMap((p, i) => kept.has(p) ? [p] : kept.has(cutUp[i - 1]) && kept.has(cutUp[i + 1]) ? [{ ...p, confidence: 100 }] : []);
  };
  const readings = lines.map(run => run.map(line => cut(line, admitted)));
  const agreement = compareReadings(readings);
  const units = lines.flat().flatMap((line, i) => lineUnits(readings.flat()[i], cutAll(line).words.map(w => w.bbox), agreement).map(finishUnit));
  // Short standalone headings/exclamations are real text too. Require stronger support for
  // these than for longer groups, rather than discarding every group with fewer than four letters.
  return groupUnits(dedupe(units, agreement)).map(rescueLeft).filter(ls =>
    letters(ls.map(l => l.text).join("")) >= 4 || ls.some(l => l.ws.some(w => (strong(w) && w.confidence >= 95) || (NUMBER.test(w.text) && agreement.words.has(w.bbox)))),
  ).map((ls) => {
    const hs = ls.map((l) => l.h).sort((a, b) => a - b);
    return {
      bbox: union(ls.map((l) => l.bbox)),
      lines: ls.map((l) => l.bbox),
      words: ls.flatMap((l) => l.words),
      lh: hs[hs.length >> 1],
      raw: ls.map((l) => l.text).join("\n"),
    };
  });
}
