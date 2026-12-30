# Læsehjælper

[![CI](https://github.com/eikrad/laesehjaelper/actions/workflows/ci.yml/badge.svg)](https://github.com/eikrad/laesehjaelper/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

*Danish for "reading helper". · [Dansk](README.da.md) · [Deutsch](README.de.md)*

Make photographed children's book pages easier to read. The text is recognized with OCR and replaced right on the page: the pictures stay where they are, but the text is set in a highly legible font with colored syllables or syllable arcs. Alternatively, the text can be shown on its own, large and with generous spacing. Built for children learning to read and for readers with dyslexia. Supports Danish, German and English books.

Everything runs locally in the browser. No photos are uploaded anywhere.

**Try it:** https://eikrad.github.io/laesehjaelper/

## How it works

1. Photograph the pages, or choose saved photos, and crop each one.
2. Check each page: compare the photo with the recognized text and tap “Looks right – next”. The first page opens right after the last photo.
3. Give the book a title, or leave it out, and tap “Done – read”. The book opens on page 1.

You can stop at any time. The workshop says how many pages are not checked yet, and “Continue checking” goes on with them.

## Features

- Two views: the book page with the new text in its original place, or text only
- Interface in Danish, German or English. On a first start the app takes the device's language (Danish if the device uses none of the three); a language picked under DA / DE / EN is saved and stays. The book language is a separate setting: pick it on the start screen (“The book is in …”) before taking photos; with books on the shelf, the same choice is under “New book”. On a first start it is the device's language as well; after that it stays as picked and never changes with the app language. The first photo of a new book shows the book language too (“Language of the book · Danish”): “Change” picks another one before recognition starts, for every photo of that batch, and the next new book starts in it. Using the photo as it is keeps the language without an extra tap; cancelling keeps no book and the earlier choice. Each book keeps its own language: photos added later are read in the language of the book, and the sample page uses the book language.
- Text recognition (Danish, German, English) with [PP-OCR](https://github.com/PaddlePaddle/PaddleOCR). It made fewer than a third of Tesseract's word errors on our test photos of four Danish books, which are also the photos it was set up with; real German and English books have not been tested yet. It runs on the device, downloads about 14 MB from the app's own address for the first page and then works offline if there is room to save the files; after an update of the app it may need the internet once more
- The older recognition with [Tesseract.js](https://github.com/naptha/tesseract.js) is used in browsers from before 2023 (before Safari 16.4), and when the new one does not work; the app then says so. For adults → Reading setup → App and information → “New text recognition” switches back to it
- Syllable splitting based on the Danish, German and English TeX hyphenation patterns ([hyphen](https://github.com/ytiurin/hyphen))
- Syllables shown in alternating colors (blue/red, colors adjustable), as arcs, or both
- Word parts (Danish): compound words are split into known parts, and inflection endings are shown muted (e.g. sommer|fugl|ene)
- Fonts: Andika (default), OpenDyslexic, Atkinson Hyperlegible, Lexend, Verdana
- Adjustable font size, letter spacing, line spacing and background color
- Short lines with 2–3 words in the text view (optional)
- Optional line help has a picture button directly below the page. Choose “Reading ruler” or “One line” under For adults → Reading setup → Reading aids: “Reading ruler” softly fades the rest of the page behind a light veil and leaves the current line clear; “One line” reflows the text at a larger size and shows one row at a time. Both work with book pages and text view, follow read-aloud words, and start off for each reader. The quick switch restores the chosen mode and keeps the current line when switched off and on on the same page. Use the arrows, the ↑/↓ keys, swipe vertically over the line counter, or tap a word to select its line and hear it.
- Optional “Practise words from the book” under For adults → Reading setup → Reading together and practice lets each reader explicitly save words from a book. “My practice words” is then an icon with two cards in the reading bar. Try one word, request whole-word speech, reveal its sentence and return to the source page. An adult can keep familiar words or remove them. Correct OCR first. Changed or deleted pages disable old context links. Saved words remain on this device, separately for each reader and book, and are excluded from EPUB exports.
- In the adult workshop, “Mark phrase boundaries” lets an adult choose natural word groups and preview neutral marks. Saving opens text view; the child can show or hide cues with an icon in the reading bar, which stays marked while they show. Cues start off for every reader. Showing them selects normal wrapping; choosing short lines hides them. Text corrections make old boundaries unavailable. App EPUB exports retain annotations for reimport; exported page layouts omit the marks.
- Several readers: each child has their own settings for font, spacing, syllables and reading aloud
- Read together: a few open questions per page for the adult, including your own, behind a speech-bubble button in the bottom bar (optional)
- “Book ⋯” → “Tips for reading together” in the book workshop opens five short pointers for the adult in a small window. It works offline.
- Tap a word to hear it once. Under For adults → Reading setup → Audio → “When you tap a word”, each reader can optionally choose whole word → slow individual syllables → whole word, including Danish. Single-part words are read once in either mode. New and older readers without an explicit choice start with single-word playback.
- Have the whole page read aloud with word-by-word highlighting, slow or normal; afterwards it's the child's turn ("Listen again")
- “Hyphens in the book” setting: for early readers that split words into syllables with hyphens or dots themselves (“sko-le”, “sko·le”); marks that text recognition misses are found in the photo
- Tilted photos are straightened, and “text” that OCR finds inside illustrations is filtered out
- “Book ⋯” → “Recognise the entire book again” in the workshop previews eligible, protected, missing-photo and busy pages. Manual corrections, text positions, phrase cues and OCR exclusions are protected by default; older or imported pages without reliable edit history are protected too. Explicitly include them to replace corrections and positions. Optional automatic page detection uses each stored original photo; without it, the crop stays unchanged. If detection finds no page, the previous crop is kept; a newly detected crop clears OCR exclusions. Progress and per-page results remain available through the action, and cancellation finishes the current page. Failed, deleted or newly edited pages keep their existing content; page order, links, language and custom questions are preserved. Everything stays on the device.
- Every page is read four times (as is, and with a flattened background at three sizes) and the readings are combined, so text on tinted pictures is found too and the result depends less on how the page was cropped
- Check each page: “Check text” in the workshop shows the photo and the recognised text together, one above the other or side by side from 840 px. Correct the text and tap “Looks right – next” to go through the book in order; the page list shows which pages are checked. A page still waiting for its text can be skipped, and “Crop again” starts over from the photo. After new photos, the app leads through the new pages and ends with the book title; photos added during such a check join the pages still to come in it; “Continue checking” in the workshop leads through all pages that are not checked yet. Checked pages stay checked in app EPUB exports. Recognising a page again takes its check back; correcting its text does not.
- Correct the recognized text; set your own syllable breaks with `·` (e.g. `hun·den`)
- Reviewed reading-word corrections supplement print hyphenation: for example `hun·den`, `O·ma` and `ap·ple`. The small lists cover common Danish, German and English words and preserve the original spelling and case.
- Move or resize text boxes on the book page with your finger (“Page ⋯” → “Move text boxes”), e.g. if the new text runs into a picture. Explicitly resized boxes fit independently of other paragraphs, up to the chosen reading size, so a cramped footer cannot keep an enlarged speech bubble tiny. Moving a box without changing its size preserves automatic sizing.
- Under “Page ⋯” → “Exclude areas from text recognition”, draw rectangles or enter percentage bounds for areas such as footers. Save to recognize the page again; this replaces manual text corrections. Exclusions stay with the page and survive app EPUB export/import. Cropping again or replacing the photo clears them. The original photograph remains intact and excluded areas are not added to the reading text.
- Headings stay larger than body text, and bold words are detected and set in bold (editable with `*word*`)
- Reading mode keeps the page, page arrows and reading helpers, with preparation and settings hidden. On tablets and laptops it fills the whole screen without browser bars (Fullscreen API), and leaving fullscreen with the system gesture also ends reading mode. iPhone and the installed app keep the plain reading mode
- Show the original text with one tap to spot recognition errors
- Bookshelf first: stored books open from large covers with only the title below. A slim bar on the cover shows where in the book the page turned to last lies; the book opens there again, and just opening a link to a page does not change that. The bar shows a place, not what has been read, and a book with one page has none. Screen readers hear the number of pages and “Continue on page …”. The last tile, “New book”, asks for the language of the book and where the photos come from. What adults need sits in one quiet row below the covers: “Try a sample”, “How does it work?” (the introduction on demand), the app language, opening an e-book, installing and “About”. With no books yet, the shelf is the introduction: one sentence on what happens to a page, a self-made example of a page as it is read by default, “Try a sample” (no book needed) and “Photograph a page” side by side, and a note that photos and books stay on this device. The app language and opening a Læsehjælper e-book sit below it, under “Other options”. Books, page order and reading positions stay on the device.
- The sample is a short, self-made illustrated page in the book language, recognised beforehand, so it opens in the real reader at once, without a photo or waiting for text recognition. Under the header, “Compare” switches between “Book photo” and “Reading view”, one at a time. “Try coloured syllables” shows the optional aid on the same page and takes it away again; it is only shown in the sample and never changes the saved reading settings (see “What does the research say?”). “Photograph your own page” starts the family's first book, and “Back to the bookshelf” leaves the sample. The sample never takes a place on the shelf and can be opened again at any time.
- The same book can be read in several tabs. Once it has been changed in one of them, the others say so when an adult comes back to the workshop or wants to add photos, crop, mark something or recognise the whole book again. They show text that was not saved, for copying, and load the newest version. A tab that is only used for reading can go on reading.
- A photo that cannot be prepared for saving, for example because the device is short of memory, does not replace the page on the device. The app names the page, and “Save again” tries once more. If the picture without the printed text cannot be made when the same photo is recognised again, the page keeps its earlier text and picture.
- Taking photos: “Photograph a page” opens the device camera directly; “Choose saved photos” right below it picks one or several saved photos at once. With books on the shelf, “New book” asks first: “Take a photo” or “Choose saved photos”. In the workshop, the “+” after the thumbnails (“Add pages”), “Insert page before”, “Insert page after” and “Replace photo” ask the same. A separate camera choice is needed because Chrome on Android 14 and later opens its photo picker, without a camera, for a picture-only file chooser.
- Reading and preparing books have separate views. Reading fits the complete book page above one compact bar with read-aloud and pictorial line help, between large round page-turn buttons; on tablets in landscape and laptops these sit at the screen edges beside the page, where the thumbs rest. After the last page, a calm end of the book offers going back to the books or reading it again from the start. Aa contains text size and view, plus text-only controls when relevant. The header shows the book title and a clearly readable page position. “For adults” is a quiet icon in its corner, a grown-up with a child, and the only way into the adult area while reading. Its menu starts with “Reading aids”, which opens reading setup on the aids, such as coloured syllables, and says who a change affects: with a named reader (“Reader: Emma”), the reading settings apply only to that reader, while view, the original page, reading together, the parent gate, the text recognition trial and the app language are shared by all readers; with the one reader the app created, changes apply to every book read with these settings. Below it are the full reading setup and, grouped under “This book”, “Correct this page” and “Edit book”; book language and printed-hyphen choices belong to the workshop (“Book ⋯” → “Book settings”). Back returns through reading to the bookshelf, and page links survive reload.
- The book workshop has one header row: “Back to reading”, the editable book title and “Book ⋯”, which holds exports, book recognition, settings, reading tips and Delete book. The selected page has one main “Check text” action and a “Page ⋯” menu for its tools. The workshop opens with the finished page; “Check text” replaces it with the photo and its text, and “Back to the book” returns. Thumbnails show page number and status (such as “Ready” or “Checked”) without per-page controls. Below 840 px they form a compact horizontal strip; wider screens keep the list beside the selected page. Above the pages, it says how many are not checked yet. Menus support touch, mouse and keyboard. “Back to reading” returns to the selected page; “For adults” → “Correct this page” from reading opens the photo with its text, ready for typing.
- A parent gate asks for a two-second hold on the “For adults” icon, with visible progress in a bar below it. It works with touch, mouse, Enter and Space. A short tap explains the hold; anyone who cannot hold a button chooses “I can't hold it down” there and confirms with “Open”, without a time limit. The gate is on for new installs and can be switched off under For adults → Reading setup → App and information; devices that used the app before keep their choice. This prevents accidental taps; it is not a security lock.
- Cropping: automatically suggests corners and curved edges from the outline of a central page and straightens it, including when one edge leaves the photo. Corners and curved edges can be adjusted; manual adjustments take priority over detection and are saved for later recropping. “Cancel” (or Escape) leaves a photo out without making a page; with several photos it reads “Skip this photo” and the next one opens. Cancelling a new crop or replacement photo keeps the page as it was, and cancelling the only photo of a new book returns to the bookshelf without an empty book.
- Select a page in the workshop and choose “Page ⋯” → “Move earlier” or “Move later” to reorder it. “Insert page before” and “Insert page after” add missing photos at that position, including multiple photos in selection order. “Replace photo” keeps the page’s position and link; the new photo and its recognised text replace the old content only after you accept the crop. The replacement step explains that manual text corrections will be discarded before opening the camera or the photo chooser. “Page ⋯” → “Delete page” deletes the selected page; “Page deleted” offers “Undo” for 10 seconds, also after a reload, and brings the page back at its place with its photo, text and corrections. Only the latest deletion can be undone. The only page of a book cannot be deleted; delete the book instead (“Book ⋯” → “Delete book”), which asks you to tap again.
- E-book: save a book as EPUB 3 (fixed layout, opens in any reading app) and import it again losslessly
- PDF: “Book ⋯” → “Save as PDF” in the book workshop downloads a printable book with the same page layout as the EPUB, including pictures, syllable colours and arcs. Fonts are embedded and text stays selectable. Pages keep the photo proportions; choose “Fit to page” when printing on A4. Export runs on the device and also works offline: if the selected font is unavailable, the PDF uses the bundled OpenDyslexic font and says so.
- Installable as an app and usable offline
- The screen stays on while a book is open, so it does not go dark in the middle of a page; after 10 minutes without a touch or reading aloud it may turn off again (in browsers with the Screen Wake Lock API)

## Development

```bash
npm install
npm run build       # outputs dist/
npm run typecheck   # TypeScript (strict)
npm run lint        # Biome for TypeScript
npm test            # unit tests (Vitest)
npm run test:e2e    # end-to-end tests in Chromium (Playwright)
```

CI (`.github/workflows/ci.yml`) runs lint, the type check, unit tests, build and end-to-end tests on every push and pull request. `main` is only deployed to GitHub Pages when everything passes.

## Structure

The project is written in TypeScript (strict).

- `src/index.html`: page HTML and CSS
- `src/app.ts`: app logic (UI, text recognition, bookshelf)
- `src/layout.ts`: turns raw OCR output into clean text lines and paragraphs with positions (filters illustration noise)
- `src/ppocr/`: the text recognition with PP-OCR and ONNX Runtime (its worker, its files, and its Danish corrections)
- `src/pagedetect.ts`: finds the page in the photo and straightens it (OpenCV), including curved pages
- `src/pagecurve.ts`: fits smooth page-edge curves to the detected outline
- `src/page-check.ts`: page status, the way through a book being checked, and which taps count
- `src/silben.ts`: syllable splitting (Danish, German, English)
- `src/syllable-words.ts`: reviewed word corrections for reading syllables
- `src/guide.ts`, `src/guide-view.ts`: visual reading lines and the optional line-guide display
- `src/db.ts`: stores books on the device (IndexedDB)
- `src/epub.ts`: EPUB export and import
- `src/pdf.ts`, `src/pdf-layout.ts`: PDF creation and measurement of the export's text layout
- `src/prep.ts`: image preparation for OCR (background flattening)
- `src/sw.ts`: service worker (offline, installation)
- `src/types.ts`: shared types
- `build.ts`: builds `dist/` with esbuild and copies Tesseract, OpenCV and language files; `build-ppocr.ts` checks and copies the files of PP-OCR
- `tests/`: unit tests, end-to-end tests and self-made test pages
- `docs/research/`: literature reviews behind "What does the research say?"

## What does the research say?

Læsehjælper is a reading tool, not a treatment. Its settings are based on what studies of beginning readers and children with dyslexia show. The full literature reviews, with every source checked, are in [docs/research](docs/research/README.md).

**What helps most is not a setting on the screen.**

- **Teaching:** Systematic, early teaching of letters, sounds and sounding out is the best-supported help for dyslexia. Effects are moderate, and larger in the first school years and with more hours (Hall et al. 2023; McArthur et al. 2018; Galuschka et al. 2014). In a Danish trial, small-group lessons in grade 1 cut the share of at-risk children who could hardly read from 37 % to 15 % (Gellert et al. 2024). Læsehjælper does not replace this teaching. Danish is one of the languages in which children take longest to read accurately (Seymour et al. 2003).
- **Practice with an adult:** Parents help most when they listen to their child read and help with specific skills, more than when they only read to the child (Sénéchal & Young 2008). In a Danish trial with 1,587 second graders, a few books and simple advice – praise effort, talk about the story, don't correct every slip – improved reading (Andersen & Nielsen 2016). Reading apps work far better with an adult involved (McTigue et al. 2020).

The optional workshop tips draw on Andersen & Nielsen (2016) and Sénéchal & Young (2008), cited below. The Danish trial tested books and parent advice together; it did not test this app guide.

**The settings help less, and not every child:**

- **Spacing:** More space between letters reduces reading errors for some children, but studies disagree, many find no change in speed, and the benefit is not specific to dyslexia (Zorzi et al. 2012; Hakvoort et al. 2017; Łuniewska et al. 2022). Widening letter spacing without widening the gaps between words slows reading (Galliussi et al. 2020), so Læsehjælper widens word spacing automatically.
- **Short lines** help some readers with dyslexia, especially those with weak visual attention; others read better with normal lines. The studies tested teenagers, not young children (Schneps et al. 2013).
- **Line guide:** A study of 177 adults found speed gains for some digital ruler designs, without better comprehension (Niklaus et al. 2023). It does not establish benefits for our mask or one-line view in young children. Both start off.
- **Personal word practice (off by default):** Context and vocabulary additions helped maintain taught words in Petersen-Brown & Burns (2019, [DOI:10.1037/spq0000294](https://doi.org/10.1037/spq0000294)), with trade-offs in teaching time. The updated rehearsal review reports mixed findings (Petersen-Brown et al. 2026, [DOI:10.1037/spq0000702](https://doi.org/10.1037/spq0000702)). These studies do not validate this app interface, an optimal review schedule or automatic mastery decisions. Practise letter–sound decoding with an adult, then reread in context; the app does not score, time or infer mastery.
- **Adult phrase cues (off by default):** Rodgers, D’Agostino, Levin & Rasinski (2025, [DOI:10.1111/1467-9817.70002](https://doi.org/10.1111/1467-9817.70002)) studied ten struggling English-speaking readers aged 6–9 in adult-supported readers theatre. Results were clearer for expression and phrasing; automaticity gains were limited. This does not establish broad comprehension gains or effectiveness in Danish/German or in this interface. Adults choose meaningful groups and model expressive reading. Browser speech may not reproduce their phrasing. No automatic detector or required fading schedule is used.
- **Font:** Special dyslexia fonts do not improve reading speed or accuracy (meta-analysis: Azzarello et al. 2026), and children often prefer ordinary fonts (Wery & Diliberto 2017). The default is therefore Andika, a plain, clear font; OpenDyslexic can be chosen if your child likes it.
- **Coloured syllables** made no difference to reading speed in an eye-tracking study (Häikiö et al. 2015). Some weaker beginners read single words more accurately with them (Lopes & Barrera 2019). A separate German class study found a small gain in grade 2 using syllable arcs, not colours (Dreschinski 2022, a dissertation); this does not establish a benefit from coloured syllables. Any benefit from colours seems to be early, small and mainly for long words. Coloured syllables have never been tested in Danish, where written and spoken syllables often differ. A review recommends them only for some children and only while they move on to fluent reading (Brügelmann 2025, a report, not peer-reviewed). Hyphens inside words slow reading down (Häikiö et al. 2015). That is why syllable colours start switched off: an adult can enable them under Reading setup → Reading aids → “Syllables” → “Colour”, and each new reader starts without them. Devices that used the app before keep their own choice. A further option per reader, “Long words only”, marks syllables (colours or arcs) only on words with three or more syllables, where the aids seem to help most (Brügelmann 2025).
- **Word parts (Danish):** Teaching children to notice word parts helps them read and spell long words, also in Danish (Goodwin & Ahn 2010; Arnbak & Elbro 2000; Gellert et al. 2021). Showing word parts on the page builds on this but has not been tested itself.
- **Reading aloud** helps children understand a text, though the effect is modest (Wood et al. 2018), and listening alone does not teach reading. Highlighting each word did not add to comprehension in a small study (Keelor et al. 2023) and did not help children learn new words (Gerbier et al. 2018). In that study the children were pulled along by the voice, and most preferred no highlighting, though the weakest readers tended to like it. Word highlighting during read-aloud is therefore a setting per reader, off for new readers; devices that used the app before keep it on.
- **Listen first, then read:** Reading the same text again after hearing it makes reading more fluent, mostly on the practised text (Lee & Yoon 2017); in whole classes the effect is small (Lauer-Schmaltz et al. 2014). Reading new pages helps about as much (Zimmermann et al. 2021).
- **Tap a word:** Hearing hard words on request while reading helped children in training studies, including Danish pupils who heard the word in parts and then whole (Olson & Wise 1992; Elbro et al. 1996). The app speaks tapped words once by default; whole–syllables–whole playback is an explicit choice per reader in all three languages. Isolated written syllables may sound different from their sounds in the word, especially in reduced Danish speech (Trecca et al. 2021). The studies do not establish this exact optional sequence or the pronunciation accuracy of browser voices. See the [listening-check notes](docs/research/danish-word-speech.md).
- **Coloured backgrounds or overlays** have no proven effect beyond placebo (Griffiths et al. 2016; Suttle et al. 2018). The background colour is purely a matter of comfort.
- **A calm reading screen:** Interactive extras in digital storybooks do not help children understand the story, and mini-games harm understanding (Takacs, Swart & Bus 2015; Bus et al. 2026). Keeping adult tools in a separate workshop is a design inference from that research; the studies did not test this navigation.
- **Reading together:** Talking about a book with open questions helps young children's vocabulary (Mol et al. 2008), but mainly at age 2–3, and later studies find smaller effects (Noble et al. 2019). The questions in Læsehjælper are therefore optional and off by default.

Sources:

- Hall et al. 2023, *Reading Research Quarterly* — [doi:10.1002/rrq.477](https://doi.org/10.1002/rrq.477)
- McArthur et al. 2018, *Cochrane Database of Systematic Reviews* — [doi:10.1002/14651858.CD009115.pub3](https://doi.org/10.1002/14651858.CD009115.pub3)
- Galuschka et al. 2014, *PLOS ONE* — [doi:10.1371/journal.pone.0089900](https://doi.org/10.1371/journal.pone.0089900)
- Gellert et al. 2024, *NyS – Nydanske Sprogstudier* — [doi:10.7146/nys.v1i66.148749](https://doi.org/10.7146/nys.v1i66.148749)
- Seymour et al. 2003, *British Journal of Psychology* — [doi:10.1348/000712603321661859](https://doi.org/10.1348/000712603321661859)
- Sénéchal & Young 2008, *Review of Educational Research* — [doi:10.3102/0034654308320319](https://doi.org/10.3102/0034654308320319)
- Andersen & Nielsen 2016, *PNAS* — [doi:10.1073/pnas.1607946113](https://doi.org/10.1073/pnas.1607946113)
- McTigue et al. 2020, *Reading Research Quarterly* — [doi:10.1002/rrq.256](https://doi.org/10.1002/rrq.256)
- Zorzi et al. 2012, *PNAS* — [doi:10.1073/pnas.1205566109](https://doi.org/10.1073/pnas.1205566109)
- Hakvoort et al. 2017, *Journal of Experimental Child Psychology* — [doi:10.1016/j.jecp.2017.07.010](https://doi.org/10.1016/j.jecp.2017.07.010)
- Łuniewska et al. 2022, *Learning and Instruction* — [doi:10.1016/j.learninstruc.2021.101576](https://doi.org/10.1016/j.learninstruc.2021.101576)
- Galliussi et al. 2020, *Annals of Dyslexia* — [doi:10.1007/s11881-020-00194-x](https://doi.org/10.1007/s11881-020-00194-x)
- Schneps et al. 2013, *PLOS ONE* — [doi:10.1371/journal.pone.0071161](https://doi.org/10.1371/journal.pone.0071161), [doi:10.1371/journal.pone.0075634](https://doi.org/10.1371/journal.pone.0075634)
- Niklaus et al. 2023, *CHI* — [doi:10.1145/3544548.3581367](https://doi.org/10.1145/3544548.3581367)
- Azzarello et al. 2026, *Annals of Dyslexia* — [doi:10.1007/s11881-026-00389-8](https://doi.org/10.1007/s11881-026-00389-8)
- Wery & Diliberto 2017, *Annals of Dyslexia* — [doi:10.1007/s11881-016-0127-1](https://doi.org/10.1007/s11881-016-0127-1)
- Häikiö et al. 2015, *Journal of Cognitive Psychology* — [doi:10.1080/20445911.2014.982126](https://doi.org/10.1080/20445911.2014.982126)
- Lopes & Barrera 2019, *Estudos de Psicologia (Natal)* — [doi:10.22491/1678-4669.20190035](https://doi.org/10.22491/1678-4669.20190035)
- Dreschinski 2022, dissertation, PH Heidelberg — [doi:10.46586/SLLD.254](https://doi.org/10.46586/SLLD.254)
- Brügelmann 2025, report on peDOCS, not peer-reviewed — [doi:10.25656/01:34472](https://doi.org/10.25656/01:34472)
- Goodwin & Ahn 2010, *Annals of Dyslexia* — [doi:10.1007/s11881-010-0041-x](https://doi.org/10.1007/s11881-010-0041-x)
- Arnbak & Elbro 2000, *Scandinavian Journal of Educational Research* — [doi:10.1080/00313830050154485](https://doi.org/10.1080/00313830050154485)
- Gellert et al. 2021, *Reading Research Quarterly* — [doi:10.1002/rrq.325](https://doi.org/10.1002/rrq.325)
- Wood et al. 2018, *Journal of Learning Disabilities* — [doi:10.1177/0022219416688170](https://doi.org/10.1177/0022219416688170)
- Keelor et al. 2023, *Annals of Dyslexia* — [doi:10.1007/s11881-023-00281-9](https://doi.org/10.1007/s11881-023-00281-9)
- Gerbier et al. 2018, *Computer Speech & Language* — [doi:10.1016/j.csl.2017.07.003](https://doi.org/10.1016/j.csl.2017.07.003)
- Lee & Yoon 2017, *Journal of Learning Disabilities* — [doi:10.1177/0022219415605194](https://doi.org/10.1177/0022219415605194)
- Lauer-Schmaltz et al. 2014, *Didaktik Deutsch* — [doi:10.25656/01:17152](https://doi.org/10.25656/01:17152)
- Zimmermann et al. 2021, *Remedial and Special Education* — [doi:10.1177/0741932519855058](https://doi.org/10.1177/0741932519855058)
- Olson & Wise 1992, *Reading and Writing* — [doi:10.1007/BF01027488](https://doi.org/10.1007/BF01027488)
- Elbro et al. 1996, *Scandinavian Journal of Psychology* — [doi:10.1111/j.1467-9450.1996.tb00647.x](https://doi.org/10.1111/j.1467-9450.1996.tb00647.x)
- Trecca et al. 2021, *Language Learning* — [doi:10.1111/lang.12450](https://doi.org/10.1111/lang.12450)
- Griffiths et al. 2016, *Ophthalmic & Physiological Optics* — [doi:10.1111/opo.12316](https://doi.org/10.1111/opo.12316)
- Suttle et al. 2018, *Clinical and Experimental Optometry* — [doi:10.1111/cxo.12676](https://doi.org/10.1111/cxo.12676)
- Takacs, Swart & Bus 2015, *Review of Educational Research* — [doi:10.3102/0034654314566989](https://doi.org/10.3102/0034654314566989)
- Bus et al. 2026, *Early Education and Development* — [doi:10.1080/10409289.2025.2571978](https://doi.org/10.1080/10409289.2025.2571978)
- Mol et al. 2008, *Early Education and Development* — [doi:10.1080/10409280701838603](https://doi.org/10.1080/10409280701838603)
- Noble et al. 2019, *Educational Research Review* — [doi:10.1016/j.edurev.2019.100290](https://doi.org/10.1016/j.edurev.2019.100290)

## Known limitations

- Word parts rely on a word list and simple rules: words not on the list stay whole, and ambiguous words (e.g. “anden”) are not split. Danish only so far.
- Words outside the reviewed correction lists still use print hyphenation patterns, which may omit single-letter syllables or choose unsuitable reading boundaries. Written groups are not a phonetic transcription, especially in Danish; pronunciation can vary. Check the text and correct boundaries with `·`. These manual corrections stay in the book on the device and are not collected or uploaded.
- Text on top of illustrations or in decorative fonts is recognized less reliably.
- Only the old letters are removed: the paper or picture under them is filled in from their surroundings (inpainting), so uneven light and paper texture stay as they were. On an illustration, the new text gets a soft light halo. Fine, regular patterns can look a little blurred where the text was.
- On the book page, text size and spacing apply as far as the page has room: the size comes first, then as much of the spacing as fits. When the page has no room for the chosen size, the settings say so; for really large text, use the text-only view.
- Page detection is conservative: aim at one page in the middle of the photo, with at least three edges visible. A frame is suggested only when the page edges are clearly visible; if the fold is faint or the edge of a picture is just as clear, set the corners yourself. Always check the frame before accepting: it can cut off a narrow strip of the page or include a strip of the page beside or below.
- Automatic curvature follows the visible page edges. A hidden or clipped edge gives no curvature information; folds inside the page and complex bends can still need manual adjustment of the edge midpoints.
- The same book can be open in several tabs, and reading works in all of them. The first tab to save a change wins: if you come back to the workshop in another one, or change something there, that tab stops, saves nothing over the newer version, shows what you typed so that you can copy it, and offers to load the newest version. Photos and other changes that were not saved there have to be made again.
- After an app update, reload tabs that were already open. An older version of the app still running in another tab does not follow this rule and can overwrite newer changes.

The reading-word corrections distinguish syllables from permitted print line breaks: see the [Danish Language Council's guidance](https://sproget.dk/typiske-problemer/orddeling/), [German official rules, §84](https://www.rechtschreibrat.com/DOX/RfdR_Amtliches-Regelwerk_2024.pdf), and [IES guidance on English syllable types](https://ies.ed.gov/use-work/resource-library/resource/other-resource/supporting-your-childs-reading-home). The lists are maintained in this project; no external dictionary is bundled for these corrections.

## Roadmap

The roadmap is organised into epics and stories (see [CONTRIBUTING.md](CONTRIBUTING.md)). [ROADMAP.md](ROADMAP.md) lists every open issue in planned order (Now, Next, Later, Ideas); what is planned carries the [`roadmap` label](https://github.com/eikrad/laesehjaelper/issues?q=is%3Aissue%20is%3Aopen%20label%3Aroadmap). Report ideas and bugs as an [issue](https://github.com/eikrad/laesehjaelper/issues/new). Want to contribute? See [CONTRIBUTING.md](CONTRIBUTING.md).

## Disclaimer

Læsehjælper is a free hobby project, not a finished product. Text recognition and syllable splitting make mistakes, so always check the text before a child reads it. The app does not replace teaching, reading support or a dyslexia assessment.

Photos and books are processed and stored only on the user's own device. Books are protected by copyright: only use Læsehjælper for books you have access to, for private use, and do not share converted books unless you hold the rights.

The software is provided as is, without warranty of any kind.

## License

The code is released under the [MIT License](LICENSE). Third-party components have their own licenses, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Full font and PDF-component notices are in [`licenses/`](licenses/). The built app includes an offline “Licences and fonts” page, linked from the start page's about section.
