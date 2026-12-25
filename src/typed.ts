// Text an adult has typed that the device does not have yet (#285). It is kept until exactly that input is
// stored. Comparing texts would not do: X, then Y, then X again are three inputs, and storing the first
// says nothing about the third.

/** One text as it was typed. Typing again makes a new one, also for the same words. */
export interface Input {
  readonly field: "title" | "text" | "question";
  /** The page it belongs to; the title belongs to the book. */
  readonly page?: string;
  readonly text: string;
}
export type Drafts = ReturnType<typeof createDrafts>;

/** The latest typed text of every field of a book that the device does not have. */
export function createDrafts() {
  const latest = new Map<string, Input>();
  const key = (field: Input["field"], page = "") => `${field} ${page}`;
  return {
    type(field: Input["field"], text: string, page?: string): Input {
      const input: Input = { field, text, ...(page === undefined ? {} : { page }) };
      latest.set(key(field, page), input);
      return input;
    },
    latest: (field: Input["field"], page?: string): Input | undefined => latest.get(key(field, page)),
    all: (): Input[] => [...latest.values()],
    /** These inputs are stored, or have been given up. */
    settle(inputs: Iterable<Input>) { for (const i of inputs) if (latest.get(key(i.field, i.page)) === i) latest.delete(key(i.field, i.page)); },
    /** The page is gone for good. */
    dropPage(page: string) { for (const [k, i] of latest) if (i.page === page) latest.delete(k); },
  };
}
