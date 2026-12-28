import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrialReader, type FromWorker, IDLE_MS, START_MS, STALL_MS, type ToWorker, type TrialFiles, type WorkerPort } from "../../src/ppocr/client";

const files = (): TrialFiles => ({ script: new ArrayBuffer(1), runtime: new ArrayBuffer(2), detection: new ArrayBuffer(3), recognition: new ArrayBuffer(4) });
const picture = () => ({ data: new Uint8ClampedArray(16), width: 2, height: 2 });

/** Workers that do nothing by themselves; the test answers for them. */
function setup() {
  const started: (WorkerPort & { got: ToWorker[]; ended: boolean })[] = [], state = { visible: true, loads: 0, aborted: false };
  let load = async (): Promise<TrialFiles> => files();
  const reader = createTrialReader({
    load: (signal, loaded) => { state.loads++; signal.addEventListener("abort", () => { state.aborted = true; }); loaded(0.5); return load(); },
    start: () => {
      const w = { got: [] as ToWorker[], ended: false, onmessage: null, onerror: null, onmessageerror: null, postMessage(m: ToWorker) { w.got.push(m); }, terminate() { w.ended = true; } };
      started.push(w);
      return w;
    },
    visible: () => state.visible,
  });
  const say = (message: FromWorker, w = started[started.length - 1]) => w.onmessage?.({ data: message } as MessageEvent);
  const settle = () => vi.advanceTimersByTimeAsync(0);
  return { reader, started, state, say, settle, loadWith: (f: typeof load) => { load = f; } };
}
/** Begin reading a page and bring the worker to the point where it has the picture. */
async function reading(s: ReturnType<typeof setup>, progress = vi.fn()) {
  const result = s.reader.read(picture(), progress);
  await s.settle(); s.say({ ready: true }); await s.settle();
  return { result, progress };
}

describe("The worker of the optional text recognition", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("Loads its files, reads a page and tells how far it is", async () => {
    const s = setup(), { result, progress } = await reading(s);
    expect(s.started[0].got.map(m => Object.keys(m)[0])).toEqual(["files", "picture"]);
    s.say({ done: 1, all: 4 }); s.say({ lines: [] });
    expect(await result).toEqual({ lines: [] });
    expect(progress.mock.calls).toEqual([["loading", 0.5], ["reading", 0.25]]);
  });
  it("Keeps the worker for the next page and ends it when no more pages come", async () => {
    const s = setup(), first = await reading(s);
    s.say({ lines: [] }); await first.result;
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000);
    const second = s.reader.read(picture(), () => {});
    await vi.advanceTimersByTimeAsync(2000);   // The end that was planned after the first page does not hit the second.
    expect(s.started).toHaveLength(1); expect(s.started[0].ended).toBe(false);
    s.say({ lines: [] }); expect(await second).toEqual({ lines: [] });
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(s.started[0].ended).toBe(true);
    await reading(s);
    expect(s.started).toHaveLength(2);
  });
  it("Reports each way to fail once, ends the worker and ignores what comes later", async () => {
    const ways: ((s: ReturnType<typeof setup>) => void)[] = [
      s => s.say({ error: "out of memory" }),
      s => s.started[0].onerror?.({ message: "crashed" } as ErrorEvent),
      s => s.started[0].onmessageerror?.({} as MessageEvent),
      s => s.say({ lines: "none" } as unknown as FromWorker),
    ];
    for (const fail of ways) {
      const s = setup(), { result, progress } = await reading(s);
      fail(s); s.say({ lines: [] }); s.say({ done: 3, all: 4 });
      expect(await result).toHaveProperty("failed");
      expect(s.started[0].ended).toBe(true); expect(progress).toHaveBeenCalledTimes(1);
    }
  });
  it("Fails if its files cannot be loaded or no worker can be started", async () => {
    const s = setup(); s.loadWith(async () => { throw new Error("offline"); });
    expect(await s.reader.read(picture(), () => {})).toHaveProperty("failed");
    const none = createTrialReader({ load: async () => files(), start: () => { throw new Error("no workers"); }, visible: () => true });
    expect(await none.read(picture(), () => {})).toHaveProperty("failed");
  });
  it("Fails if a picture cannot be handed over, to a new worker or a warm one", async () => {
    const s = setup(), { result } = await reading(s);
    s.say({ lines: [] }); await result;
    s.started[0].postMessage = () => { throw new Error("could not be cloned"); };
    expect(await s.reader.read(picture(), () => {})).toHaveProperty("failed");
    const next = s.reader.read(picture(), () => {}); await s.settle();
    s.started[1].postMessage = () => { throw new Error("could not be cloned"); };
    s.say({ ready: true });
    expect(await next).toHaveProperty("failed");
  });
  it("Gives a slow connection time, but not without end", async () => {
    const s = setup(); let arrived: (f: TrialFiles) => void = () => {};
    s.loadWith(() => new Promise(r => { arrived = r; }));
    const result = s.reader.read(picture(), () => {}), done = vi.fn(); result.then(done);
    await vi.advanceTimersByTimeAsync(START_MS - 5000);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toHaveProperty("failed"); expect(s.state.aborted).toBe(true);
    arrived(files()); await s.settle();
    expect(s.started).toHaveLength(0);
  });
  it("Fails when reading stands still, and counts only the time the page is visible", async () => {
    const s = setup(), { result } = await reading(s), done = vi.fn(); result.then(done);
    await vi.advanceTimersByTimeAsync(STALL_MS - 5000);
    s.say({ done: 1, all: 9 });   // Progress starts the time again.
    await vi.advanceTimersByTimeAsync(STALL_MS - 5000);
    s.state.visible = false;
    await vi.advanceTimersByTimeAsync(10 * STALL_MS);
    expect(done).not.toHaveBeenCalled();
    s.state.visible = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toHaveProperty("failed");
  });
  it("Stops at once when the trial is switched off, which is not a failure", async () => {
    const s = setup(), { result } = await reading(s);
    s.reader.stop(); s.say({ error: "late" });
    expect(await result).toEqual({ stopped: true }); expect(s.started[0].ended).toBe(true);
    const loading = setup(); loading.loadWith(() => new Promise(() => {}));
    const waiting = loading.reader.read(picture(), () => {});
    loading.reader.stop();
    expect(await waiting).toEqual({ stopped: true }); expect(loading.state.aborted).toBe(true);
    loading.reader.stop();   // Nothing to stop.
  });
});
