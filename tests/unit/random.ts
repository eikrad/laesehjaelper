// Random numbers that are the same in every run (mulberry32), for tests that try many sequences.
export function random(seed: number) {
  const below = (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let z = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) % n;
  };
  return {
    below,
    /** True once in `n` times. */
    once: (n: number) => below(n) === 0,
    pick: <T>(from: readonly T[]): T => from[below(from.length)],
    shuffled<T>(from: readonly T[]): T[] {
      const all = [...from];
      for (let i = all.length - 1; i > 0; i--) { const j = below(i + 1); [all[i], all[j]] = [all[j], all[i]]; }
      return all;
    },
  };
}
/** How many times the usual number of random sequences to try: RANDOM_TESTS=20 npm test. */
export const effort = Number(process.env.RANDOM_TESTS ?? 1);
/** The seed to start after. */
export const start = Number(process.env.RANDOM_FROM ?? 0);
