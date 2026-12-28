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
  const state = { outcome: async () => page(), words: async () => (w: string) => w === "læs", runs: true, asked: 0 };
  const store = { getItem: (k: string) => { if (denied) throw new Error("denied"); return stored[k] ?? null; }, setItem: (k: string, v: string) => { if (denied) throw new Error("denied"); stored[k] = v; } };
  const stop = vi.fn(), forget = vi.fn(async () => {}), failed = vi.fn();
  const trial = createTrial({ store: () => store, reader: { read: async () => { state.asked++; return state.outcome(); }, stop }, forget, canRun: () => state.runs, words: () => state.words(), failed });
  const read = async (lang = "da") => (await trial.read(() => ({ data: new Uint8ClampedArray(4), width: 200, height: 200 }), lang, () => {}))?.readings.map(r => r.text);
  return { trial, state, stored, stop, forget, failed, read };
}

describe("The optional text recognition", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("Is off until an adult switches it on, and then stays on", async () => {
    const s = setup();
    expect(s.trial.on()).toBe(false); expect(await s.read()).toBeUndefined(); expect(s.state.asked).toBe(0);
    s.trial.set(true);
    expect(await s.read()).toEqual(["læs"]);
    expect(setup({ stored: s.stored }).trial.on()).toBe(true);
  });
  it("Ends its worker and deletes its files when it is switched off, also in another tab", async () => {
    const stored = {}, a = setup({ stored }), b = setup({ stored });
    a.trial.set(true); expect(b.trial.on()).toBe(true);
    a.trial.set(false);
    expect(a.stop).toHaveBeenCalled(); expect(a.forget).toHaveBeenCalled(); expect(b.trial.on()).toBe(false);
  });
  it("Works for the time being on a device that stores nothing", () => {
    const s = setup({ denied: true });
    expect(s.trial.on()).toBe(false); s.trial.set(true); expect(s.trial.on()).toBe(true);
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
