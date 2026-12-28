// The optional text recognition (PP-OCR, #307) as the app uses it: whether it is on, and what it reads.
// Where it answers null, the page is read with Tesseract.
import type { OcrData } from "../types";
import type { Outcome, TrialReader } from "./client";
import type { Picture } from "./lines";
import { toOcr } from "./page";

/** The choice is kept apart from the other settings: every tab saves those as a whole, and one that was
 *  opened before the trial was switched off would switch it on again. */
const KEY = "laesehjaelper-ppocr";
/** The Danish word list is a help, not a condition. */
export const WORDS_MS = 10_000;

export interface TrialAppPorts {
  store(): Pick<Storage, "getItem" | "setItem">;
  reader: TrialReader;
  /** Delete the files kept for use offline. */
  forget(): Promise<void>;
  canRun(): boolean;
  /** Looks a word up in the Danish list. */
  words(): Promise<(word: string) => boolean>;
  /** Tell the adult that pages are read with the usual recognition for now. */
  failed(): void;
}

export function createTrial(ports: TrialAppPorts) {
  /** The choice on a device that stores nothing. */
  let unstored = false;
  /** After a failure, until the app is opened again or the trial is switched on again: no page waits for the same failure. */
  let paused = false;
  const on = (): boolean => { try { return ports.store().getItem(KEY) === "an"; } catch { return unstored; } };
  const fail = (e: unknown) => { console.error(e); paused = true; ports.failed(); return null; };

  return {
    on,
    set(wanted: boolean) {
      unstored = wanted; paused = false;
      try { ports.store().setItem(KEY, wanted ? "an" : "aus"); } catch { /* It holds until the app is closed. */ }
      if (!wanted) { ports.reader.stop(); ports.forget(); }
    },
    /** The page in the form of src/ocr-readings.ts: one reading, and the angle to turn the picture by. */
    async read(picture: () => Picture, lang: string, progress: Parameters<TrialReader["read"]>[1]): Promise<{ readings: OcrData[]; angle: number } | null> {
      if (!on() || paused) return null;
      try {
        if (!ports.canRun()) throw new Error("This browser cannot run the text recognition");
        const pixels = picture(), { width, height } = pixels;
        const words = lang === "da" ? ports.words().catch(() => null) : null;
        const outcome: Outcome = await ports.reader.read(pixels, progress);
        if ("stopped" in outcome) return null;
        if ("failed" in outcome) return fail(outcome.failed);
        const listed = words && await Promise.race([words, new Promise<null>(r => { setTimeout(r, WORDS_MS, null); })]);
        const { angle, data } = toOcr(outcome.lines, width, height, lang, listed ?? (() => false));
        return { readings: [data], angle };
      } catch (e) { return fail(e); }
    },
  };
}
