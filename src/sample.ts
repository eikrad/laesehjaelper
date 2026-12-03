/**
 * The sample page (#265): a short, self-made illustrated page, recognised beforehand, that a parent
 * opens in the real reader to compare the photo with the reading view before taking their own photo.
 * The prepared files are made by tests/fixtures/make-pages.ts and tests/fixtures/make-recognised.ts.
 */

/** The text of the sample page in each book language. The prepared photos print exactly these words. */
export const SAMPLE_TEXT: Record<string, string> = {
  da: "Det lille pindsvin bor under et stort æbletræ.\n\n" +
      "Hver morgen snuser det til blomsterne. Så leder det efter biller og orme i haven.\n\n" +
      "I dag regner det. Pindsvinet ruller sig sammen og falder i søvn.",
  de: "Der kleine Igel wohnt unter einem großen Apfelbaum.\n\n" +
      "Jeden Morgen schnuppert er an den Blumen. Dann sucht er Käfer und Würmer im Garten.\n\n" +
      "Heute regnet es. Der Igel rollt sich zusammen und schläft ein.",
  en: "The little hedgehog lives under a big apple tree.\n\n" +
      "Every morning it sniffs the flowers. Then it looks for beetles and worms in the garden.\n\n" +
      "Today it is raining. The hedgehog rolls up into a ball and falls asleep.",
};

/** The prepared page for a book language, relative to the app; Danish for any other language. */
export function sampleFiles(lang: string): { data: string; photo: string; clean: string } {
  const l = lang in SAMPLE_TEXT ? lang : "da";
  return { data: `sample/${l}.json`, photo: `sample/${l}-photo.jpg`, clean: `sample/${l}-clean.jpg` };
}

/** Whether a reading mode shows syllable colours. */
export const showsColours = (mode: string): boolean => mode === "farbe" || mode === "beides";

/**
 * The reading mode shown in the sample while a parent tries coloured syllables. `colours` is the
 * parent's trial (undefined: not tried); the reader's saved mode stays untouched, so leaving the
 * sample keeps every saved preference. Arcs the reader has stay; word parts give way to syllables.
 */
export function trialMode(readerMode: string, colours: boolean | undefined): string {
  if (colours === undefined) return readerMode;
  const arcs = readerMode === "boegen" || readerMode === "beides";
  if (colours) return arcs ? "beides" : "farbe";
  return arcs ? "boegen" : readerMode === "morf" ? "morf" : "aus";
}
