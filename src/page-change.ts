// Between a page on screen and its stored record (#285): the one place that says what of a page is stored.
// Pure: addresses for showing pictures and everything else of the screen stay in src/app.ts.

import type { Row, Unchecked } from "./bookchange";
import type { OcrRegion } from "./ocr-regions";
import { pageState } from "./page-check";
import type { PhraseCues } from "./phrases";
import type { Input } from "./typed";
import type { Corners, Frame, Para } from "./types";

/** What an adult or recognition has made of a page. */
export interface PageContent {
  lang: string;
  status: "wait" | "ocr" | "done" | "error";
  text: string;
  rawText?: string;
  paras?: Para[] | null;
  workW?: number;
  workH?: number;
  corners?: Frame | Corners | null;
  phraseCues?: PhraseCues;
  ocrRegions?: OcrRegion[];
  /** Custom question for reading together. */
  question?: string;
  /** False only when recognition provenance is known; missing in older books. */
  manualEdits?: boolean;
  /** An adult has checked the text against the photo (src/page-check.ts); missing in older books. */
  checked?: boolean;
  /** Which recognition the text comes from: a new one each time recognition starts again. Missing in older books. */
  recognition?: string;
  /** The page as cropped and straightened, and the photo it comes from: as a file, or still as the canvas to be stored. */
  canvas?: HTMLCanvasElement;
  inputBlob?: Blob | null;
  photo?: HTMLCanvasElement;
  photoBlob?: Blob | null;
  /** Page with the original text painted over. */
  cleanBlob?: Blob | null;
}

/** An adult's change to a page, as the page is now. Every picture is named, so that the session can tell which ones are new. */
export function pageChange(pg: PageContent, inputs?: readonly Input[]): Unchecked {
  return {
    data: {
      manualEdits: pg.manualEdits, lang: pg.lang, status: pg.status === "done" ? "done" : "wait",
      text: pg.text, rawText: pg.rawText, paras: pg.paras || null, workW: pg.workW, workH: pg.workH,
      corners: pg.corners || null, question: pg.question || "", phraseCues: pg.phraseCues, ocrRegions: pg.ocrRegions,
      ...(pageState(pg) === "checked" ? { checked: true } : {}),
      ...(pg.recognition ? { recognition: pg.recognition } : {}),
    },
    // The file comes first: a canvas drawn from it would count as a new picture.
    pictures: { inputBlob: pg.inputBlob || pg.canvas || null, photoBlob: pg.photoBlob || pg.photo || null, cleanBlob: pg.cleanBlob || null },
    ...(inputs ? { inputs } : {}),
  };
}
/** What the first result of a recognition brings: it may only fill a page that still waits for it. */
export const pageResult = (pg: PageContent): Unchecked => ({ ...pageChange(pg), result: true });

/** What is shown of a stored page. A picture that is not stored yet is still the canvas it was given. */
export function pageFrom(row: Row): PageContent & Pick<Row, "id" | "deleted"> {
  const { bookId: _book, revision: _old, inputBlob, photoBlob, cleanBlob, ...content } = row;
  const file = (picture: unknown) => (picture instanceof Blob ? picture : null);
  const drawn = (picture: unknown) => (picture && !file(picture) ? picture as HTMLCanvasElement : undefined);
  return {
    // Every field, so that none of an earlier state stays when this one takes its place.
    manualEdits: undefined, rawText: undefined, paras: undefined, workW: undefined, workH: undefined, corners: undefined, question: undefined,
    phraseCues: undefined, ocrRegions: undefined, checked: undefined, recognition: undefined, deleted: undefined,
    ...content as Partial<PageContent>, id: row.id, lang: row.lang as string, text: (row.text ?? "") as string, status: row.status === "done" ? "done" : "wait",
    canvas: drawn(inputBlob), inputBlob: file(inputBlob), photo: drawn(photoBlob), photoBlob: file(photoBlob), cleanBlob: file(cleanBlob),
  };
}

/** Whether two states of a page have the same text from the same recognition, so that a check of one is a check of the other. */
export const sameText = (a: PageContent, b: PageContent) =>
  a.status === b.status && a.recognition === b.recognition && a.text === b.text && JSON.stringify(a.paras ?? null) === JSON.stringify(b.paras ?? null);
