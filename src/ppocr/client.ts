// Starts, watches and ends the worker of the optional text recognition.
//
// Whatever goes wrong there, the page is read all the same, with Tesseract. So `read` always answers,
// exactly once, and never throws.
import type { Picture } from "./lines";
import type { ReadLine } from "./page";

/** The files the recognition needs, already checked (src/ppocr/files.ts). */
export interface TrialFiles { script: ArrayBuffer; runtime: ArrayBuffer; detection: ArrayBuffer; recognition: ArrayBuffer }
export type ToWorker = { files: Omit<TrialFiles, "script"> } | { picture: Picture };
export type FromWorker = { ready: true } | { done: number; all: number } | { lines: ReadLine[] } | { error: string };
/** What is used of a Worker. */
export interface WorkerPort extends Pick<Worker, "terminate"> {
  postMessage(message: ToWorker, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror: ((e: MessageEvent) => void) | null;
}

export interface TrialPorts {
  /** Fetch the files; `loaded` hears which share of them is there. */
  load(signal: AbortSignal, loaded: (share: number) => void): Promise<TrialFiles>;
  start(script: ArrayBuffer): WorkerPort;
  /** Whether the tab is on screen: browsers slow down or stop the others. */
  visible(): boolean;
}
export type Outcome = { lines: ReadLine[] } | { failed: unknown } | { stopped: true };

/** The first start loads about 14 MB: two minutes at 1 Mbit/s. */
export const START_MS = 300_000;
/** Reading reports every line; a page takes about 2 seconds on a laptop. */
export const STALL_MS = 60_000;
/** The worker holds about 150 MB, so it goes soon after the last page. */
export const IDLE_MS = 30_000;
const TICK_MS = 1000;

export function createTrialReader(ports: TrialPorts) {
  let worker: WorkerPort | undefined, idle: ReturnType<typeof setTimeout> | undefined;
  let stopReading: (() => void) | undefined;
  const end = () => { clearTimeout(idle); worker?.terminate(); worker = undefined; };

  async function read(picture: Picture, progress: (stage: "loading" | "reading", share: number) => void): Promise<Outcome> {
    clearTimeout(idle);
    const loading = new AbortController();
    let settled = false, left = START_MS, watch: ReturnType<typeof setInterval> | undefined;
    const outcome = await new Promise<Outcome>(resolve => {
      // The first answer counts; what a worker or a download says afterwards is too late.
      const settle = (o: Outcome) => { settled = true; resolve(o); };
      const fail = (e: unknown) => settle({ failed: e });
      stopReading = () => settle({ stopped: true });
      watch = setInterval(() => { if (ports.visible()) left -= TICK_MS; if (left <= 0) fail(new Error("The text recognition took too long")); }, TICK_MS);

      const attempt = (work: () => void) => { try { work(); } catch (e) { fail(e); } };
      const send = (w: WorkerPort) => { left = STALL_MS; w.postMessage({ picture }, [(picture.data as Uint8ClampedArray).buffer]); };
      const listen = (w: WorkerPort) => {
        w.onmessage = ({ data }: MessageEvent<FromWorker>) => {
          if (settled) return;
          if ("ready" in data) attempt(() => send(w));
          else if ("done" in data) { left = STALL_MS; progress("reading", data.done / Math.max(1, data.all)); }
          else if ("lines" in data && Array.isArray(data.lines)) settle({ lines: data.lines });
          else fail(new Error("error" in data ? data.error : "The text recognition gave no lines"));
        };
        w.onerror = e => fail(new Error(e.message));
        w.onmessageerror = () => fail(new Error("The text recognition's answer could not be read"));
      };
      const warm = worker;
      if (warm) { listen(warm); attempt(() => send(warm)); return; }
      ports.load(loading.signal, share => { if (!settled) progress("loading", share); }).then(({ script, ...files }) => {
        if (settled) return;
        worker = ports.start(script);
        listen(worker);
        worker.postMessage({ files }, Object.values(files));
      }).catch(fail);
    });
    clearInterval(watch); stopReading = undefined; loading.abort();
    if ("lines" in outcome) idle = setTimeout(end, IDLE_MS); else end();
    return outcome;
  }
  return {
    /** One page at a time; the pixels are handed over and gone afterwards. */
    read,
    /** End the worker, and what it is reading without calling that a failure. */
    stop() { stopReading?.(); end(); },
  };
}

export type TrialReader = ReturnType<typeof createTrialReader>;
