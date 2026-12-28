// What the recognition model could answer for a word, made up for tests.
import { CLASSES } from "../../src/ppocr/alphabet";

/**
 * One row of probabilities per character with a blank row after each. `doubt` names, by position, how
 * likely other characters were there; the written one gets the rest. "_" stands for a blank.
 */
export function answers(text: string, doubt: Record<number, Record<string, number>> = {}, sure = 1): { data: Float32Array; steps: number; classes: number } {
  const chars = [...text], classes = CLASSES.length, steps = chars.length * 2 + 1, data = new Float32Array(steps * classes);
  const put = (step: number, c: string, p: number) => { data[step * classes + (c === "_" ? 0 : CLASSES.indexOf(c))] += p; };
  for (let s = 0; s < steps; s += 2) put(s, "_", 1);
  chars.forEach((c, i) => {
    const others = Object.entries(doubt[i] ?? {});
    for (const [other, p] of others) put(2 * i + 1, other, p);
    put(2 * i + 1, c, others.length ? 1 - others.reduce((sum, [, p]) => sum + p, 0) : sure);
  });
  return { data, steps, classes };
}
