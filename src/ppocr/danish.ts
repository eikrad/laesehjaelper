// Danish letters the recogniser mixes up: "ae" for æ, "o" for ø, and a lone ø that it leaves out.
//
// The model reads all Latin languages, so it is often unsure of the letters only Danish has. A wrong
// correction is worse than none: it turns a right word into another one. So a word is changed only when
// the recogniser saw the Danish letter itself in that place and was unsure of what it wrote instead,
// and when the word list has exactly one such word and does not know the word as it was read. Names, old
// spellings ("Aarhus", "Haand") and other languages are why å is never put in and a capitalised word
// never gets an ø. Measured on photos of four books: 94 words corrected, no right word changed (#307).
import { morphParts } from "../morpheme";
import { chance, type Char, classOf, type Step } from "./decode";

/** From this probability on, the recogniser saw the other letter too. */
const SEEN = 0.05;
/** From this probability on, it was sure of the letter it wrote. */
const CERTAIN = 0.95;
const SHORTEST = 3;
/** Disputed places in one word; more of them are noise. */
const PLACES = 5;
/** An ø left out between two spaces was still this likely. */
const LONE = 0.1;

/** How likely a letter was, large or small, at best in the steps from `from` up to `to`. */
function likeliest(steps: Step[], from: number, to: number, small: string, large: string): number {
  return Math.max(0, ...steps.slice(Math.max(0, from), to).map(s => chance(s, classOf(small)) + chance(s, classOf(large))));
}

/** Listed, a form of a listed word, or made of listed words. */
function known(word: string, listed: (w: string) => boolean): boolean {
  if (listed(word)) return true;
  const parts = morphParts(word, listed);
  return parts.length > 1 && parts[0].text.length >= SHORTEST;
}

/** The text of a word, with æ or ø where that is certain enough. `listed` answers for small letters. */
export function danishWord(word: Char[], steps: Step[], listed: (w: string) => boolean): string {
  const read = word.map(c => c.text).join(""), parts = read.match(/^([^\p{L}\d]*)(\p{L}+)([^\p{L}\d]*)$/u);
  // A few signs count as two in JavaScript, or do so in small letters: places would no longer match.
  if (!parts || parts[2].length < SHORTEST || word.length !== read.length || parts[2].toLowerCase().length !== parts[2].length) return read;
  const [, before, core, after] = parts, low = core.toLowerCase(), chars = word.slice(before.length, before.length + core.length);
  const places = [...low.matchAll(/ae|æe|o/g)].map(m => ({ at: m.index, old: m[0], to: m[0] === "o" ? "ø" : "æ" }));
  if (!places.length || places.length > PLACES || known(low, listed)) return read;

  const put = (text: string, at: typeof places, letter = (to: string, _: string) => to): string =>
    at.reduceRight((w, p) => w.slice(0, p.at) + letter(p.to, w.slice(p.at, p.at + p.old.length)) + w.slice(p.at + p.old.length), text);
  // Every choice of places, as the bits of a number.
  const choices = Array.from({ length: 2 ** places.length - 1 }, (_, bits) => places.filter((_, i) => (bits + 1) >> i & 1)).filter(c => listed(put(low, c)));
  if (choices.length !== 1) return read;

  const [choice] = choices;
  if (core[0] !== low[0] && choice.some(p => p.to === "ø")) return read;
  const doubtful = choice.every(p => {
    const disputed = chars.slice(p.at, p.at + p.old.length), seen = likeliest(steps, disputed[0].from - 1, disputed[disputed.length - 1].to + 1, p.to, p.to.toUpperCase());
    return seen >= SEEN && disputed.some(c => c.p < CERTAIN);
  });
  if (!doubtful) return read;
  return before + put(core, choice, (to, old) => old[0] === old[0].toLowerCase() ? to : to.toUpperCase()) + after;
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
    if (p < LONE) return;
    const text = chance(steps[at], classOf("Ø")) > chance(steps[at], classOf("ø")) ? "Ø" : "ø";
    out.push({ text, p, from: at, to: at + 1, mid: at + 0.5 });
  });
  return out;
}
