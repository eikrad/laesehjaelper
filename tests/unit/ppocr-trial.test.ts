import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Outcome } from "../../src/ppocr/client";
import { readSteps } from "../../src/ppocr/decode";
import { createTrial, WORDS_MS } from "../../src/ppocr/trial";
import { answers } from "./ppocr-steps";

/** A page with the one word "laes", in which æ was seen too. */
function page(): Outcome {
  const a = answers("laes", { 1: { "æ": 0.4 } });
  return { lines: [{ box: { cx: 100, cy: 100, w: 72, h: 48, angle: 0 }, steps: readSteps(a.data, a.steps, a.classes), step: 8, ink: { top: new Uint8Array(72).fill(72), bottom: new Uint8Array(72), rows: 72 } }] };
}
function setup({ stored = {} as Record<string, string>, denied = false } = {}) {
  const state = { outcome: async () => page(), words: async () => (w: string) => w === "læs", runs: true, asked: 0, full: false };
  const store = { getItem: (k: string) => { if (denied) throw new Error("denied"); return stored[k] ?? null; }, setItem: (k: string, v: string) => { if (denied || state.full) throw new Error("denied"); stored[k] = v; } };
  const stop = vi.fn(), forget = vi.fn(async () => {}), failed = vi.fn();
  const trial = createTrial({ store: () => store, reader: { read: async () => { state.asked++; return state.outcome(); }, stop }, forget, canRun: () => state.runs, words: () => state.words(), failed });
  const read = async (lang = "da") => (await trial.read(() => ({ data: new Uint8ClampedArray(4), width: 200, height: 200 }), lang, () => {}))?.readings.map(r => r.text);
  return { trial, state, stored, stop, forget, failed, read };
}

describe("The new text recognition", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("Is on from the start, and stays off once an adult has switched it off", async () => {
    const s = setup();
    expect(s.trial.on()).toBe(true); expect(await s.read()).toEqual(["læs"]);
    s.trial.set(false); s.state.asked = 0;
    expect(setup({ stored: s.stored }).trial.on()).toBe(false); expect(await s.read()).toBeUndefined(); expect(s.state.asked).toBe(0);
    s.trial.set(true);
    expect(await s.read()).toEqual(["læs"]);
    expect(setup({ stored: s.stored }).trial.on()).toBe(true);
  });
  it("Is off without a word in a browser that cannot run it, unless an adult asks for it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = setup(); s.state.runs = false;
    expect(s.trial.on()).toBe(false); expect(await s.read()).toBeUndefined(); expect(s.failed).not.toHaveBeenCalled();
    s.trial.set(true); expect(s.trial.on()).toBe(true);
  });
  it("Ends its worker and deletes its files when it is switched off, also in another tab", async () => {
    const stored = {}, a = setup({ stored }), b = setup({ stored });
    a.trial.set(true); expect(b.trial.on()).toBe(true);
    a.trial.set(false);
    expect(a.stop).toHaveBeenCalled(); expect(a.forget).toHaveBeenCalled(); expect(b.trial.on()).toBe(false);
  });
  it("Works for the time being on a device that stores nothing, or nothing more", () => {
    const s = setup({ denied: true });
    expect(s.trial.on()).toBe(true); s.trial.set(false); expect(s.trial.on()).toBe(false);
    for (const was of ["an", "aus"]) {
      const full = setup({ stored: { "laesehjaelper-ppocr": was } }), wanted = was === "aus"; full.state.full = true;
      full.trial.set(wanted); expect(full.trial.on()).toBe(wanted);
      full.trial.changed("laesehjaelper-ppocr"); expect(full.trial.on()).toBe(!wanted);   // Another tab could store its choice: that one is newer.
    }
  });
  it("Follows another tab: switched off there, it stops here and stores nothing itself", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const stored: Record<string, string> = {}, s = setup({ stored }); s.trial.set(true);
    s.state.outcome = async () => ({ failed: new Error("no memory") });
    await s.read(); expect(s.failed).toHaveBeenCalledTimes(1);
    stored["laesehjaelper-ppocr"] = "aus"; s.trial.changed("laesehjaelper-ppocr");
    expect(s.stop).toHaveBeenCalledTimes(1); s.trial.changed("other"); expect(s.stop).toHaveBeenCalledTimes(1); expect(stored["laesehjaelper-ppocr"]).toBe("aus");
    stored["laesehjaelper-ppocr"] = "an"; s.trial.changed("laesehjaelper-ppocr"); s.state.outcome = async () => page();
    expect(await s.read()).toEqual(["læs"]);   // Switched on again: it is tried again.
  });
  it("Gives the page back at once when it is switched off, also while waiting for the word list and when it is on again by then", async () => {
    const never = () => new Promise<never>(() => {});
    for (const wait of ["outcome", "words"] as const) for (const again of [false, true]) {
      const s = setup(); s.trial.set(true); s.state[wait] = never;
      const reading = s.read(), done = vi.fn(); reading.then(done);
      await vi.advanceTimersByTimeAsync(0); expect(done).not.toHaveBeenCalled();
      s.trial.set(false); if (again) s.trial.set(true);
      await vi.advanceTimersByTimeAsync(0); expect(done).toHaveBeenCalledWith(undefined);
    }
  });
  it("Gives the page back when another tab switched it off and on again before this one heard of it", async () => {
    const s = setup(); s.trial.set(true); s.state.outcome = () => new Promise(() => {});
    const reading = s.read(), done = vi.fn(); reading.then(done);
    s.trial.changed("laesehjaelper-ppocr"); s.trial.changed("laesehjaelper-ppocr");   // Both times "on" is stored already.
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledWith(undefined); expect(s.stop).toHaveBeenCalled(); expect(s.failed).not.toHaveBeenCalled(); expect(s.forget).not.toHaveBeenCalled();
  });
  it("Does not report what fails after it was switched off", async () => {
    let fail: (e: Error) => void = () => {};
    const s = setup(); s.trial.set(true); s.state.outcome = () => new Promise((_, r) => { fail = r; });
    const reading = s.read(); await vi.advanceTimersByTimeAsync(0);
    s.trial.set(false); s.trial.set(true); fail(new Error("late"));
    expect(await reading).toBeUndefined(); expect(s.failed).not.toHaveBeenCalled();
    s.state.outcome = async () => page(); expect(await s.read()).toEqual(["læs"]);
  });
  it("Says once that it failed and then leaves pages to the usual recognition, until switched on again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = setup(); s.trial.set(true); s.state.outcome = async () => ({ failed: new Error("no memory") });
    expect(await s.read()).toBeUndefined(); expect(await s.read()).toBeUndefined();
    expect(s.failed).toHaveBeenCalledTimes(1); expect(s.state.asked).toBe(1); expect(s.trial.on()).toBe(true);
    s.state.outcome = async () => page(); s.trial.set(true);
    expect(await s.read()).toEqual(["læs"]);
  });
  it("Treats an answer that makes no sense as a failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = setup(); s.trial.set(true); s.state.outcome = async () => ({ lines: [{}] } as unknown as Outcome);
    expect(await s.read()).toBeUndefined(); expect(s.failed).toHaveBeenCalledTimes(1);
  });
  it("Asks a browser that cannot run it for nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = setup(); s.trial.set(true); s.state.runs = false;
    expect(await s.read()).toBeUndefined(); expect(s.failed).toHaveBeenCalledTimes(1); expect(s.state.asked).toBe(0);
  });
  it("Is not a failure when it is switched off while it reads", async () => {
    const s = setup(); s.trial.set(true); s.state.outcome = async () => ({ stopped: true });
    expect(await s.read()).toBeUndefined(); expect(s.failed).not.toHaveBeenCalled();
  });
  it("Reads on without the Danish word list, and does not wait for it for long", async () => {
    const s = setup(); s.trial.set(true);
    s.state.words = async () => { throw new Error("offline"); };
    expect(await s.read()).toEqual(["laes"]);
    s.state.words = () => new Promise(() => {});
    const waiting = s.read(); await vi.advanceTimersByTimeAsync(WORDS_MS);
    expect(await waiting).toEqual(["laes"]);
    const words = vi.fn(); s.state.words = words;
    expect(await s.read("de")).toEqual(["laes"]); expect(words).not.toHaveBeenCalled();
  });
});
