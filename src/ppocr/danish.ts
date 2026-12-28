// Danish letters the recogniser misses: "ae" or "æe" for æ, and a lone ø that it leaves out.
//
// The model reads all Latin languages, so it is often unsure of the letters only Danish has. A wrong
// correction is worse than none: it turns a right word into another one. So a word is changed only when
// the recogniser saw the æ itself in that place and was unsure of what it wrote instead, and when the
// word list has exactly one such word and does not know the word as it was read.
// "o" never becomes ø inside a word, nor "aa" å: neither corrected anything on the photos of four books,
// and "kokken" or "kod" would become "køkken" and "kød" (#307).
// Known limits: read this unsurely, a name such as "Jaeger" becomes "Jæger". Of all forms of the words
// in the list, only "paen" and "læen(s)" would change, which are far rarer than "pæn" and "læn".
import { morphParts } from "../morpheme";
import { chance, type Char, classOf, type Step } from "./decode";

/** From this probability on, the recogniser saw the other letter too. */
const SEEN = 0.1;
/** From this probability on, it was sure of the letter it wrote. */
const CERTAIN = 0.95;
/** Disputed places in one word; more of them are noise. */
const PLACES = 5;

/** How likely a letter was, large or small, at best in the steps from `from` up to `to`. */
function likeliest(steps: Step[], from: number, to: number, small: string, large: string): number {
  return Math.max(0, ...steps.slice(Math.max(0, from), to).map(s => chance(s, classOf(small)) + chance(s, classOf(large))));
}

/** The text of a word, with æ where that is certain enough. `listed` answers for small letters. */
export function danishWord(word: Char[], steps: Step[], listed: (w: string) => boolean): string {
  // A hyphen at either end marks a part of a word, such as "kon-" at the end of a line.
  const read = word.map(c => c.text).join(""), parts = read.match(/^([^\p{L}\d\p{Pd}]*)(\p{L}{3,})([^\p{L}\d\p{Pd}]*)$/u);
  // A few signs count as two in JavaScript, or do so in small letters: places would no longer match.
  if (!parts || word.length !== read.length || parts[2].toLowerCase().length !== parts[2].length) return read;
  const [, before, core, after] = parts, low = core.toLowerCase(), chars = word.slice(before.length, before.length + core.length);
  const places = [...low.matchAll(/ae|æe/g)].map(m => m.index);
  if (!places.length || places.length > PLACES || known(low, places, listed)) return read;

  const put = (text: string, at: number[]): string =>
    at.reduceRight((w, p) => w.slice(0, p) + (w[p] === w[p].toLowerCase() ? "æ" : "Æ") + w.slice(p + 2), text);
  // Every choice of places, as the bits of a number.
  const choices = Array.from({ length: 2 ** places.length - 1 }, (_, bits) => places.filter((_, i) => (bits + 1) >> i & 1)).filter(c => listed(put(low, c)));
  if (choices.length !== 1) return read;
  const doubtful = choices[0].every(p => likeliest(steps, chars[p].from - 1, chars[p + 1].to + 1, "æ", "Æ") >= SEEN && Math.min(chars[p].p, chars[p + 1].p) < CERTAIN);
  return doubtful ? before + put(core, choices[0]) + after : read;
}

/** Listed, a form of a listed word, or made of listed words. The list has base forms only. */
function known(word: string, places: number[], listed: (w: string) => boolean): boolean {
  if (listed(word) || listed(word.replace(/des?$/, ""))) return true;   // "aede", from "ae".
  let cut = 0;
  const cuts = morphParts(word, listed).slice(0, -1).map(p => { cut += p.text.length; return cut; });
  // "laes" is not "la" with an ending: so short a word counts only if it does not part the letters in question.
  return cuts.length > 0 && (cuts[0] > 2 || !places.some(p => cuts[0] === p + 1));
}

/** "ø" (island) is a word of its own: it is put back where the recogniser saw it but wrote nothing after a space. */
export function withLoneO(chars: Char[], steps: Step[]): Char[] {
  const out: Char[] = [];
  chars.forEach((c, i) => {
    out.push(c);
    const next = chars[i + 1], end = next ? next.from : steps.length;
    if (c.text !== " " || (next && /[\p{L}\d]/u.test(next.text))) return;
    let p = 0, at = -1;
    for (let t = c.to; t < end; t++) { const here = likeliest(steps, t, t + 1, "ø", "Ø"); if (here > p) { p = here; at = t; } }
    if (p < SEEN) return;
    const text = chance(steps[at], classOf("Ø")) > chance(steps[at], classOf("ø")) ? "Ø" : "ø";
    out.push({ text, p, from: at, to: at + 1, mid: at + 0.5 });
  });
  return out;
}
