/** The word of `text` that has the keyboard focus, if any. */
export function focusedWord(text: HTMLElement): HTMLElement | null {
  const focused = document.activeElement;
  return focused && text.contains(focused) ? focused.closest<HTMLElement>(".w") : null;
}

/**
 * Give the keyboard focus back after the words of `text` were drawn again. It stays on the word that had it.
 * When that word is gone, is no button any more, or another text has another word in its place, `elsewhere`
 * puts the focus on what is around the words: never on another word, which Enter would then choose.
 */
export function refocusWord(focused: HTMLElement, text: HTMLElement, elsewhere: () => void) {
  const word = text.querySelector<HTMLElement>(`.w[role="button"][data-i="${focused.dataset.i}"]`);
  if (word && word.dataset.word === focused.dataset.word) word.focus({ preventScroll: true }); else elsewhere();
}
