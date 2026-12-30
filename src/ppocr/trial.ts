// The new text recognition (PP-OCR, tried in #307 and now the standard) as the app uses it: whether it is on, and what it reads.
// Where it answers null, the page is read with Tesseract.
import type { OcrData } from "../types";
import type { Outcome, TrialReader } from "./client";
import type { Picture } from "./lines";
import { toOcr } from "./page";

/** The choice is kept apart from the other settings: every tab saves those as a whole, and one that was
 *  opened before it was switched off would switch it on again. Without a choice it is on where the browser can run it. */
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
  /** The choice, where the device could not store it. */
  let unstored: boolean | undefined;
  /** After a failure, until the app is opened again or the trial is switched on again: no page waits for the same failure. */
  let paused = false;
  /** Give back the page that is being read. */
  let cancel = () => {};
  const stored = (): string | null => { try { return ports.store().getItem(KEY); } catch { return null; } };
  const on = (): boolean => {
    if (unstored !== undefined) return unstored;
    const choice = stored();
    return choice === "an" || (choice === null && ports.canRun());
  };
  const switched = (giveBack = !on()) => { paused = false; if (giveBack) { cancel(); ports.reader.stop(); } if (!on()) ports.forget(); };

  async function attempt(picture: () => Picture, lang: string, progress: Parameters<TrialReader["read"]>[1], cancelled: () => boolean): Promise<{ readings: OcrData[]; angle: number } | null> {
    try {
      if (!ports.canRun()) throw new Error("This browser cannot run the text recognition");
      const pixels = picture(), { width, height } = pixels;
      const words = lang === "da" ? ports.words().catch(() => null) : null;
      const outcome: Outcome = await ports.reader.read(pixels, progress);
      if ("stopped" in outcome) return null;
      if ("failed" in outcome) throw outcome.failed;
      const listed = words && await Promise.race([words, new Promise<null>(r => { setTimeout(r, WORDS_MS, null); })]);
      const { angle, data } = toOcr(outcome.lines, width, height, lang, listed ?? (() => false));
      return { readings: [data], angle };
    } catch (e) {
      if (!cancelled()) { console.error(e); paused = true; ports.failed(); }
      return null;
    }
  }

  return {
    on,
    set(wanted: boolean) {
      try { ports.store().setItem(KEY, wanted ? "an" : "aus"); unstored = undefined; } catch { unstored = wanted; }
      switched();
    },
    /** Another tab has stored something under this key (null: deleted everything). It may have switched off and
     *  on again before this one hears of it, so what is being read is given back in any case. */
    changed(key: string | null) { if (key === null || key === KEY) { unstored = undefined; switched(true); } },
    /** The page in the form of src/ocr-readings.ts: one reading, and the angle to turn the picture by. */
    async read(picture: () => Picture, lang: string, progress: Parameters<TrialReader["read"]>[1]) {
      if (!on() || paused) return null;
      let over = false;
      const given = new Promise<null>(back => { cancel = () => { over = true; back(null); }; });
      return Promise.race([given, attempt(picture, lang, progress, () => over)]);
    },
  };
}
