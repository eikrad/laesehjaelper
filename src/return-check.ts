interface Tab {
  /** An adult has a book open in the workshop. A child who reads is not interrupted. */
  watching(): boolean;
  /** Something is open or under way that the answer must not end, above all a photo on its way from the camera. */
  occupied(): boolean;
  /** Ask whether another tab has changed the book, and act on it if that is still `wanted` then. Never rejects. */
  ask(wanted: () => boolean): Promise<void>;
}

/** When to ask, after an adult has come back to the tab, whether the book was changed in another one (#285). */
export function createReturnCheck(tab: Tab) {
  let due = false, asking = false;
  async function askIfDue() {
    if (!tab.watching()) due = false;
    if (!due || asking || tab.occupied()) return;
    due = false; asking = true;
    await tab.ask(() => {
      if (tab.occupied()) due = true;   // Begun meanwhile: asked once it has ended.
      return tab.watching() && !due;
    });
    asking = false;
    askIfDue();
  }
  return {
    /** The adult is back in the tab, or in the workshop. */
    back() { due = true; askIfDue(); },
    /** Something that kept the tab occupied has ended. */
    free: askIfDue,
  };
}
