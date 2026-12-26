import type { Refusal } from "./sessions";
import type { Input } from "./typed";

type Texts = (key: string, values?: Record<string, string | number>) => string;

/** A typed text that could not be stored. `number` is the page it was typed on, if the device knows the page. */
export interface RefusedText { field: Input["field"]; number?: number; text: string }
const ORDER: Input["field"][] = ["title", "text", "question"];

/** The refused texts there are to copy, in the order of the book: its title, then page by page. */
export function refusedTexts({ texts, book }: Pick<Refusal, "texts" | "book">): RefusedText[] {
  const at = (i: Input) => (i.page === undefined ? -1 : (book?.pageIds ?? []).indexOf(i.page)), last = Infinity;
  const place = (i: Input) => (i.page === undefined ? -1 : at(i) < 0 ? last : at(i));
  return texts.filter(i => i.text.trim())
    .sort((a, b) => (place(a) === place(b) ? ORDER.indexOf(a.field) - ORDER.indexOf(b.field) : place(a) - place(b)))
    .map(i => ({ field: i.field, ...(at(i) < 0 ? {} : { number: at(i) + 1 }), text: i.text }));
}

/**
 * The notice in place of a book that another tab has changed or deleted (#285): what was typed here and not
 * stored, to be copied, and the way to the newest version. The texts are only in memory, here as in the refusal.
 */
export class OutdatedView {
  private refusal: Refusal | null = null;
  private loading = false;
  private readonly box = this.el("outdated");
  constructor(private t: Texts, actions: {
    /** Open the newest version in place of the notice. False: it could not be read. */
    load(bookId: string): Promise<boolean>;
    leave(refusal: Refusal): void;
  }) {
    this.el("outdatedLoad").onclick = async () => {
      const { refusal } = this;
      if (!refusal || this.loading) return;
      this.loading = true; this.say(this.el("outdatedStatus"), "");
      const loaded = await actions.load(refusal.bookId).finally(() => { this.loading = false; });
      if (!loaded && this.refusal === refusal) this.say(this.el("outdatedStatus"), this.t("bookNotLoaded"));
    };
    this.el("outdatedStart").onclick = () => { if (this.refusal) actions.leave(this.refusal); };
  }
  get open() { return !this.box.hidden; }
  show(refusal: Refusal) {
    const texts = refusedTexts(refusal), gone = refusal.reason === "deleted";
    this.refusal = refusal;
    this.el("outdatedTitle").textContent = this.t(gone ? "bookGoneTitle" : "outdatedTitle");
    this.el("outdatedText").textContent = this.t(gone ? "bookGoneText" : "outdatedText");
    this.el("outdatedRefused").hidden = gone || !refusal.work;
    this.el("outdatedCopy").hidden = !texts.length;
    this.el("outdatedLoad").hidden = gone;
    this.say(this.el("outdatedStatus"), "");
    this.el("outdatedTexts").replaceChildren(...texts.map((text, i) => this.field(text, i)));
    this.box.hidden = false;
    this.el("outdatedTitle").focus();   // Also when it is shown again: whoever cannot see it hears it.
  }
  hide() {
    this.box.hidden = true; this.refusal = null;
    this.el("outdatedTexts").replaceChildren();
  }
  private el(id: string): HTMLElement { return document.getElementById(id)!; }
  /** As a new element each time, so that the same words are read out again. */
  private say(status: HTMLElement, message: string) {
    const span = document.createElement("span"); span.textContent = message;
    status.replaceChildren(...(message ? [span] : []));
  }
  private field({ field, number, text }: RefusedText, i: number): HTMLElement {
    const what = this.t({ title: "titlePh", text: "pageText", question: "ownQ" }[field]);
    const block = document.createElement("div"), label = document.createElement("label"), area = document.createElement("textarea");
    const copy = document.createElement("button"), status = document.createElement("span"), row = document.createElement("div");
    block.className = "outdated-field"; row.className = "outdated-copy";
    label.id = `refusedLabel${i}`; label.htmlFor = area.id = `refused${i}`;
    label.textContent = number === undefined ? what : this.t("refusedOn", { what, n: number });
    area.readOnly = true; area.value = text; area.rows = Math.min(8, text.split("\n").length + Math.floor(text.length / 60));
    copy.type = "button"; copy.className = "btn-ghost"; copy.textContent = this.t("copyText"); copy.setAttribute("aria-describedby", label.id);
    status.setAttribute("role", "status");
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(text); this.say(status, this.t("textCopied")); }
      catch { area.focus(); area.select(); this.say(status, this.t("copyByHand")); }
    };
    row.append(copy, status); block.append(label, area, row);
    return block;
  }
}
