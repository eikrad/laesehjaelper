// Text an adult has typed that the device does not have yet (#285).
/** One text as it was typed. Typing again makes a new one, also for the same words. */
export interface Input { readonly field: "title" | "text" | "question"; readonly page?: string; readonly text: string }
