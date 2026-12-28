// From the recognition model's answers to characters and words.
//
// The model looks at a line in narrow steps from left to right and says for each one how likely every
// character is, or a blank for "no new character here" (connectionist temporal classification). The
// same character in neighbouring steps is one character; a blank between them makes it two.
import { CLASSES } from "./alphabet";

/** The likeliest class of one step and its probability, and the others worth keeping. */
export interface Step { best: number; p: number; others: Map<number, number> }
/** A character, its probability, and the steps it was read in: from `from` up to, not including, `to`. */
export interface Char { text: string; p: number; from: number; to: number; mid: number }

const FAINT = 0.0005;
/** The alphabet has æ, ø, å and other letters twice. What is said for either counts for the first. */
const FIRST = CLASSES.map(c => CLASSES.indexOf(c));
export const classOf = (char: string): number => CLASSES.indexOf(char);
export const chance = (step: Step, cls: number): number => step.best === cls ? step.p : step.others.get(cls) ?? 0;

export function readSteps(data: ArrayLike<number>, steps: number, classes: number): Step[] {
  if (classes !== CLASSES.length || data.length !== steps * classes) throw new Error(`The recognition model does not fit its alphabet: ${classes} classes`);
  return Array.from({ length: steps }, (_, t) => {
    const sums = new Float64Array(classes), others = new Map<number, number>();
    for (let c = 0; c < classes; c++) sums[FIRST[c]] += data[t * classes + c];
    let best = 0;
    for (let c = 1; c < classes; c++) if (sums[c] > sums[best]) best = c;
    sums.forEach((p, c) => { if (c !== best && p > FAINT) others.set(c, p); });
    return { best, p: sums[best], others };
  });
}

export function characters(steps: Step[]): Char[] {
  const out: Char[] = [];
  steps.forEach(({ best, p }, t) => {
    const last = out[out.length - 1];
    if (!best) return;
    if (t && steps[t - 1].best === best) { last.to = t + 1; last.mid = (last.from + last.to) / 2; last.p = Math.max(last.p, p); }
    else out.push({ text: CLASSES[best], p, from: t, to: t + 1, mid: t + 0.5 });
  });
  return out;
}

export function splitWords(chars: Char[]): Char[][] {
  const words: Char[][] = [[]];
  for (const c of chars) if (c.text === " ") words.push([]); else words[words.length - 1].push(c);
  return words.filter(w => w.length);
}
