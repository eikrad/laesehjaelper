// Læsehjælper – application logic (UI, text recognition, bookshelf).
import { activeReaderName, addProfile, initProfiles, removeProfile, startSettings, switchProfile, syncActive, type ProfileStore } from "./profiles";
import { pageQuestions } from "./together";
import { SAMPLE_TEXT, sampleFiles, showsColours, trialMode } from "./sample";
import { harmonizeSizes, scaleToTarget, hasCustomSize } from "./fit";
import { markBold } from "./bold";
import { dragBox, transferPlaces } from "./place";
import { morphParts } from "./morpheme";
import { shortLineBreaks } from "./lines";
import { speechRate, showYourTurn, wordSteps } from "./readflow";
import { boxLineHeight, boxSpacing, DEFAULT_LH, DEFAULT_LS, wordSpacing, WORD_BASE_BOX, WORD_BASE_FLOW } from "./spacing";
import { marksSyllables, silben } from "./silben";
import { swipeDirection } from "./swipe";
import { turn } from "./pageturn";
import { bookPosition, resumePage } from "./bookshelf";
import { action, type BookRow, type Detail, type Row, same } from "./bookchange";
import * as bookStorage from "./bookstorage";
import { createSessions, type Opened, type Refusal, type Session } from "./sessions";
import type { Input } from "./typed";
import { type PageContent, pageChange, pageFrom, pageResult, sameText } from "./page-change";
import { OutdatedView, refusedTexts } from "./outdated-view";
import { PhotoBatches } from "./photo-batch";
import { createCropSession } from "./crop-session";
import { bookLanguage, firstPhotoLanguage, type FirstPhotoLanguage } from "./book-language";
import { pageActions } from "./page-actions";
import { allChecked, createTapGuard, nextToCheck, nextUnchecked, pageState, restarted, uncheckedCount, type PageState } from "./page-check";
import { createRecognitionScheduler } from "./recognition-scheduler";
import { recognitionGuard } from "./recognition-guard";
import { createReturnCheck } from "./return-check";
import { insertIndex, selectedIndex, type Placement } from "./pagelist";
import { createParentGate } from "./hold";
import { screenWakeLock } from "./wakelock";
import { readingFullscreen } from "./fullscreen";
import { type BookLocation, createNavigation, type Route } from "./navigation";
import { cleanOcr, parasFromOcr } from "./layout";
import { detectFrame, warpPage, orderCorners, frameFromCorners, toFrame } from "./pagedetect";
import type { CV } from "./pagedetect";
import { allBooks } from "./db";
import { PASSES, takeReadings } from "./ocr-readings";
import { canRun } from "./ppocr/browser";
import { createTrialReader } from "./ppocr/client";
import { createTrialFiles, type TrialManifest } from "./ppocr/files";
import { createTrial } from "./ppocr/trial";
import { flattenBackground, greyOf, releaseCanvas, resizeCanvas, rotateLike } from "./prep";
import { restoreMarks } from "./sylmarks";
import { eraseText, halo } from "./erase";
import { buildEpub, readEpub } from "./epub";
import { ReadingGuide } from "./guide-view";
import { PracticeView } from "./practice-view";
import { PhraseEditor } from "./phrase-view";
import { OcrRegionsEditor } from "./ocr-regions-view";
import { planRecognition, runRecognitionBatch, type RecognitionOutcome } from "./book-recognition";
import { BookRecognitionView } from "./book-recognition-view";
import { MenuButton } from "./menu-view";
import { maskForOcr } from "./ocr-mask";
import { phraseBoundaries, renderPhraseCues } from "./phrases";
import type { DataPage, EpubFont, EpubPage } from "./epub";
import type { PdfPage } from "./pdf";
import { measurePdfPage } from "./pdf-layout";
import { LANGUAGES, startLanguages, type Language } from "./languages";
import { type DeletedMark, deletionMark, pendingDeletions, restoreIndex, undoLeft } from "./page-undo";
import { offersCamera } from "./photo-source";
import { focusedWord, refocusWord } from "./word-focus";
import type { Corners, Frame, OcrData, Para, Point } from "./types";

/** Whether photo actions can offer the camera as their own choice (#270). */
const camera = offersCamera(globalThis.HTMLInputElement?.prototype);

/** What build.ts made for the new text recognition. */
declare const TRIAL_FILES: TrialManifest;
declare const Tesseract: {
  createWorker(langs: unknown, oem: number, options: Record<string, unknown>): Promise<TessWorker>;
};
interface TessWorker {
  setParameters(p: Record<string, string>): Promise<unknown>;
  recognize(image: HTMLCanvasElement | Blob, options?: Record<string, unknown>, output?: Record<string, boolean>): Promise<{ data: OcrData & { rotateRadians?: number } }>;
}
declare global { interface Window { cv: unknown; TRAINEDDATA: Record<string, string>; WORDS?: Record<string, string>; LaesePdf?: typeof import("./pdf") } }

interface Settings {
  font: string; size: number; ls: number; lh: number; mode: string; colors: string; bg: string;
  gate: string; orig: string; view: string; hyph: string; lang: string; ui: string; rate: string; turn: string; lines: string; together: string;
  /** Syllable colours and arcs on all words ("alle") or only on long words ("lange"). */
  sylWords: string;
  /** Highlight each word while the page is read aloud ("an") or not ("aus"). */
  highlight: string;
  guide: string;
  /** Configured guide restored by the quick switch, even after help is switched off. */
  guideLast: string;
  practice: string;
  phrases: string;
  wordPlayback: string;
}
/** Settings controlled by button groups (data-v). */
type ChoiceKey = "wordPlayback" | "practice" | "guide" | "gate" | "mode" | "colors" | "bg" | "orig" | "lang" | "ui" | "view" | "hyph" | "rate" | "turn" | "lines" | "together" | "sylWords" | "highlight";

interface Page extends PageContent {
  /** Set while a deleted page can still be brought back (src/page-undo.ts); stored with the page. */
  deleted?: DeletedMark;
  changeVersion?: number;
  batchDraft?: boolean;
  /** The recognition that was still waiting when the page was loaded from the device: it may be what closed the tab. */
  leftOver?: string;
  /** Set while the page is read again on the adult's request: text boxes that were moved go back to their places. */
  resetPlaces?: boolean;
  id?: string;
  /** The loaded copy of its book that stores it (src/sessions.ts); none in the sample. */
  owner?: Session;
  stage?: string;
  progress: number;
  error?: string;
  /** Display URL for the (cropped) page: data: or blob:. */
  img: string | null;
  /** Display URL for the page with the original text painted over. */
  clean?: string | null;
}
interface Book extends BookRow {
  title: string;
  created?: number;
  demo?: boolean;
  /** The language its photos are read in (#266); missing in books stored before, see bookLanguage. */
  lang?: string;
}
type Speech = { full: string; wordPos: { start: number; end: number; i: number }[] };

const Silben = { silben };
const Layout = { cleanOcr, parasFromOcr };
const Lib = { detectFrame, warpPage, orderCorners };

  function $<E extends Element = HTMLElement>(id: string): E {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing element #${id}`);
    return el as unknown as E;
  }
  const $in = (id: string) => $<HTMLInputElement>(id);
  const abs = (p: string) => new URL(p, location.href).href;
  const val = (e: Event) => (e.target as HTMLInputElement).value;

  // ---------- Settings ----------
  // Syllable colours start off: they help only some beginners a little (README, "What does the research say?").
  // Settings are saved at every start, so devices that used the app before keep their own choice.
  // Word highlighting during read-aloud starts off as well: it has not been shown to help, and it can
  // pull children along with the voice (Gerbier, Bailly & Bosse 2018, doi:10.1016/j.csl.2017.07.003).
  // Settings saved before it was a setting keep it on (fromEarlier in src/profiles.ts).
  // The parent gate starts on (#203); devices that used the app before keep what they had (startSettings).
  const defaults: Settings = { guideLast: "ruler", wordPlayback: "word", phrases: "aus", practice: "aus", guide: "aus", gate: "an", font: '"Andika", sans-serif', size: 32, ls: DEFAULT_LS, lh: DEFAULT_LH, mode: "aus", colors: "#2f3fe0,#e5412d", bg: "#ffffff", orig: "an", view: "side", hyph: "normal", lang: "da", ui: "da", rate: "normal", turn: "an", lines: "normal", together: "aus", sylWords: "alle", highlight: "aus" };
  let saved: Record<string, string | number> | null = null;
  try { const raw = localStorage.getItem("lesehelfer"); if (raw) saved = JSON.parse(raw); } catch {}
  const S: Settings = startSettings(defaults, saved);
  // App language and language of new books: separate, from the device on a first start, then as picked by hand (#212).
  Object.assign(S, startLanguages(saved, navigator.languages ?? [navigator.language]));
  const PROFILES = "laesehjaelper-profiles";
  let prof: ProfileStore | null = null;   // Initialized after the UI strings (first profile name).
  const save = () => {
    try {
      localStorage.setItem("lesehelfer", JSON.stringify(S));
      if (prof) { prof = syncActive(prof, S); localStorage.setItem(PROFILES, JSON.stringify(prof)); }
    } catch {}
  };

  // ---------- UI strings ----------
  const T: Record<string, Record<string, string>> = {
    da: {
      forAdults: "Til voksne", readingSetup: "Læseindstillinger", setupAppearance: "Udseende", setupAids: "Læsehjælp", setupAudio: "Oplæsning", setupPractice: "Læsning sammen og øvelse", setupApp: "App og oplysninger", setupLanguage: "Appens sprog", setupBook: "Bogens indstillinger", thisBook: "Denne bog", scopeShared: "Ændringer gælder også for andre bøger, der læses med disse indstillinger.", scopeOnly: "Visning, originalsiden, læs sammen, forældresikring, valget af tekstgenkendelse og appens sprog er fælles for alle læsere. Alt andet gælder kun for {name}, i alle bøger.",
      batchCancelled: "Stoppet", batchFinished: "Færdig",
      batchCancel: "Stop efter denne side", batchProgress: "{completed} afprøvet · {done} lykkedes · {failed} mislykkedes · {changed} ændret eller slettet · {remaining} tilbage", batchPage: "Side {n}", batchdone: "Genkendt", batchfailed: "Mislykkedes; tidligere indhold er bevaret", batchchanged: "Sprunget over: ændret eller slettet", batchFallback: "Ingen side fundet; tidligere beskæring bevaret",
      batchTitle: "Genkend hele bogen igen", batchInclude: "Genkend også manuelt redigerede sider igen", batchWarning: "Dette erstatter manuelle tekstrettelser, tekstplaceringer og sætningsmarkeringer. Ældre sider uden sikker historik beskyttes også.", batchDetect: "Find og ret automatisk bogsiden op igen", batchDetectHint: "Bruger det gemte originalfoto. Hvis ingen side findes, beholdes beskæringen. En ny beskæring fjerner markerede undtagelsesområder.", batchPlan: "{n} behandles · {manual} beskyttede · {missing} uden originalfoto · {busy} i gang", batchStart: "Start genkendelse",
      regionsTitle: "Udelad områder fra tekstgenkendelsen", regionsHint: "Tegn en firkant over hvert område, der ikke skal læses, eller indtast grænserne nedenfor. Fotoet bevares.", regionsBounds: "Grænser i procent af siden", regionLeft: "Venstre (%)", regionTop: "Øverst (%)", regionRight: "Højre (%)", regionBottom: "Nederst (%)", regionAdd: "Tilføj området", regionRemove: "Fjern område {n}", regionsClear: "Fjern alle områder", regionsSave: "Gem og genkend igen", regionsReread: "Siden genkendes igen. Manuelle tekstrettelser på siden erstattes. De markerede områder bliver stående i fotoet, men kommer ikke med i læseteksten.", regionsError: "Indtast grænser fra 0 til 100 med et område, der har både bredde og højde.", regionsPreview: "Foto med områder, der udelades fra tekstgenkendelsen",
      wordPlaybackLabel: "Når du trykker på et ord", wordPlaybackOnce: "Ordet én gang", wordPlaybackSyllables: "Ord – stavelser – ord", wordPlaybackHint: "Vælg selv, om stavelserne skal læses enkeltvis. Stemmen kan udtale en stavelse anderledes end i hele ordet, især på dansk.",
      phraseEdit: "Markér læsegrupper", phraseHint: "Vælg naturlige grupper af ord. Tryk på en streg mellem ordene for at tilføje eller fjerne et skel. Tegnsætning og et fast antal ord kan ikke alene afgøre grupperne. Gem for at læse i tekstvisning.", phraseModel: "Læs med indlevelse for barnet, og lad barnet prøve med og uden mærker. Browserens stemme følger ikke nødvendigvis dine læsegrupper. Mærker erstatter korte linjer.", phrasePreview: "Forhåndsvisning", phraseAfter: "Skel efter {word}", phraseClear: "Fjern alle skel", phraseShow: "Vis læsegrupper",
      practicePrev: "Forrige ord", practiceNext: "Næste ord", practiceClose: "Luk", practiceTitle: "Mine øveord", practiceLabel: "Øv ord fra bogen", practiceHint: "Slå til for at vælge ord, der skal øves. Ret først eventuelle tekstfejl. Ordene gemmes kun for denne læser på enheden og følger ikke med i e-bogen.", practiceChoose: "Vælg selv, om ordet skal gemmes til øvelse.", practiceHear: "Hør ordet", practiceSave: "Gem øveord", practiceEmpty: "Vælg et ord i bogen, og gem det til øvelse.", practiceTry: "Prøv at læse ordet. Du kan få hjælp og bagefter læse det i sin sætning.", practiceContext: "Vis sætningen", practicePage: "Læs på siden", practiceUnavailable: "Siden er ændret eller fjernet. Gem ordet igen fra den rettede tekst for at få en ny sætning.", practiceAdult: "Til den voksne", practiceAdultHint: "Øv bogstaver og lyde sammen. Behold gerne kendte ord til genlæsning. Du bestemmer, hvornår et ord fjernes.", practiceFamiliar: "Kendt ord (vurderet af en voksen)", practiceRemove: "Fjern øveord",

      // Optional adult advice: Andersen & Nielsen (2016), doi:10.1073/pnas.1607946113;
      // Sénéchal & Young (2008), doi:10.3102/0034654308320319. These studies did not test this app guide.
      tipsTitle: "Gode råd til fælles læsning", tipsPractice: "Dit barn bliver bedre til at læse ved at øve sig.",
      tipsListen: "Lad barnet læse for dig, og lyt.", tipsHelp: "Giv tid til et svært ord. Hjælp, og læs videre.",
      tipsCorrect: "Ret kun en læsefejl, hvis den ændrer meningen.", tipsPraise: "Ros indsatsen frem for hurtig eller fejlfri læsning.",
      tipsTalk: "Tal om historien. Spørg fx: Hvad tror du, der sker nu?",
      guideQuick: "Følg en linje",
      guideLabel: "Linjehjælp", guideRuler: "Læselineal", guideLine: "Én linje", guideHint: "Brug pilene, eller stryg op eller ned over linjetælleren.", guidePrev: "Forrige linje", guideNext: "Næste linje", guideCount: "Linje {a} af {b}",
      licenses: "Licenser og skrifter",
      pdfBook: "Gem som PDF", pdfExporting: "Laver PDF-filen …", pdfSaved: "PDF-filen er gemt: {name}", pdfFallback: "PDF-filen er gemt med OpenDyslexic, fordi den valgte skrift ikke var tilgængelig: {name}", pdfFailed: "PDF-filen kunne ikke laves. Prøv igen.",
      pageMenu: "Side", moveEarlier: "Flyt mod starten", moveLater: "Flyt mod slutningen", takePhoto: "Tag et foto", chooseSaved: "Vælg gemte fotos", chooseSavedOne: "Vælg et gemt foto", insertBefore: "Indsæt side før", insertAfter: "Indsæt side efter", replacePhoto: "Erstat foto", replacePhotoHint: "Når du erstatter et foto, erstattes også sidens tekst og manuelle tekstrettelser. Fotoet bruges først, når du har godkendt beskæringen.",
      brand1: "Læse", brand2: "hjælper", docTitle: "Læsehjælper",
      startTitle: "Gør bogsider lettere at læse",
      startOutcome: "Gør en side fra dit barns bog lettere at læse",
      startExplain: "Tag et foto af en side. Tegningerne bliver, hvor de er, og teksten sættes med store, tydelige bogstaver og mere luft. Du kan få siden læst op og selv slå hjælp som farvede stavelser til, hvis det hjælper dit barn.",
      exampleText: "Det lille pindsvin bor under et stort æbletræ.", exampleBefore: "Dit foto", exampleAfter: "Klar til at læse", exampleAlt: "En bogside som foto, og den samme side med store, tydelige bogstaver og mere luft",
      startPrivacy: "Fotos og bøger bliver på denne enhed.", startHelp: "Hvordan virker det?", startMore: "Andre muligheder",
      dropMain: "Fotografér en side",
      newBook: "Ny bog",
      continuePage: "Fortsæt på side {a} af {b}",
      dropSub: "Lige ovenfra og i godt lys, uden skygger.",
      bookLangColon: "Bogen er på", bookLang: "Bogens sprog", cropLangChange: "Skift",
      langDaFlag: "🇩🇰 Dansk", langDeFlag: "🇩🇪 Tysk", langDa: "Dansk", langDe: "Tysk", langEn: "Engelsk",
      demo: "Prøv et eksempel", demoSub: "Du behøver ingen bog",
      sampleTitle: "Eksempelside", sampleCompare: "Sammenlign", samplePhoto: "Foto af bogen", sampleReading: "Læsevisning", sampleTry: "Prøv farvede stavelser", sampleTryNote: "En valgfri hjælp. Kun i dette eksempel – de gemte læseindstillinger bliver, som de er.", sampleOwn: "Fotografér din egen side", sampleExit: "Tilbage til bogreolen",
      prevPage: "Forrige side", nextPage: "Næste side", endTitle: "Slut", endBooks: "Tilbage til dine bøger", endAgain: "Læs igen fra starten", page: "Side", pageOf: "{a} / {b}",
      read: "Læs op", stop: "Stop", adjust: "Tilpas", closeSettings: "Luk indstillinger", moreSettings: "Flere indstillinger", focus: "Læsetilstand", close: "Luk læsetilstand",
      font: "Skrift", andika: "Andika (til begyndere)", sizeHint: "Der er ikke plads til større skrift på bogens side. Vælg „Kun teksten“ for større skrift.", size: "Skriftstørrelse", letterSp: "Bogstavafstand", lineSp: "Linjeafstand",
      syllables: "Stavelser", off: "Fra", color: "Farve", arcs: "Buer", both: "Begge",
      sylColors: "Stavelsesfarver", cBlueRed: "Blå og rød", cBlueBlack: "Blå og sort", cRedBlack: "Rød og sort", cPurpleGreen: "Lilla og grøn", syl1: "1. stavelse", syl2: "2. stavelse", view: "Visning", viewPage: "Bogens side", viewText: "Kun teksten", hyph: "Bindestreger i bogen", hyphNormal: "Almindelige", hyphBook: "Stavelsesdeling", hyphHint: "Vælg „Stavelsesdeling“, hvis bogen selv deler ord med bindestreg eller prik, f.eks. „sko-le“ eller „sko·le“.",
      background: "Baggrund", bWhite: "Hvid", bCream: "Creme", bYellow: "Gul", bBlue: "Lyseblå", bGreen: "Lysegrøn",
      original: "Originalside", show: "Vis", hide: "Skjul", origAlt: "Originalside",
      editSummary: "Tjek teksten", backToBook: "Tilbage til bogen", pageText: "Sidens tekst", cropShort: "Beskær igen", checkSkip: "Spring over", checkNext: "Ser rigtigt ud – næste", allChecked: "Alle sider er tjekket.", uncheckedN: "{n} sider er ikke tjekket endnu.", unchecked1: "1 side er ikke tjekket endnu.", continueChecking: "Fortsæt med at tjekke", finishHeading: "Hvad hedder bogen?", finishHint: "Du kan også springe titlen over.", finishRead: "Færdig – læs", saving: "Gemmer …", checkNotSaved: "Side {n} kunne ikke gemmes som tjekket. Prøv igen.", notReadAgain: "Side {n} kunne ikke læses igen. Den har stadig den tidligere tekst.", noBackground: "Siden kunne ikke gøres færdig. Prøv „Genkend teksten igen“.", photoNotReady: "Billedet til side {n} kunne ikke gemmes endnu. Tryk på „Gem igen“.",
      outdatedTitle: "Bogen er blevet ændret i en anden fane", outdatedText: "Denne fane viser en ældre udgave. Hent den nyeste, før du går videre.", outdatedRefused: "Nye billeder og andre ændringer, som ikke nåede at blive gemt her, skal laves igen.",
      outdatedCopy: "Denne tekst er ikke gemt. Kopiér det, du vil beholde, før du går videre.", refusedOn: "{what}, side {n}", copyText: "Kopiér teksten", textCopied: "Teksten er kopieret", copyByHand: "Teksten kunne ikke kopieres automatisk. Den er markeret, så du selv kan kopiere den.",
      loadNewest: "Hent den nyeste udgave", bookNotLoaded: "Bogen kunne ikke hentes. Prøv igen.", bookGoneTitle: "Bogen er blevet slettet i en anden fane", bookGoneText: "Ændringer herfra kan ikke gemmes. Nye billeder skal tilføjes igen i en anden bog.",
      bookTools: "Bogværktøjer", editBook: "Rediger bog", bookMenu: "Bog", readBook: "Tilbage til læsning", correctPage: "Ret denne side", parentGate: "Forældresikring", gateOn: "Til", gateOff: "Fra", holdToEdit: "Hold knappen nede i to sekunder for at åbne voksenområdet.", gateHint: "Forebygger utilsigtede tryk. Det er ikke en sikkerhedslås.", trialSet: "Ny tekstgenkendelse", trialHint: "Læser ofte flere ord rigtigt end den ældre, som bruges, når den er slået fra. Henter ca. 14 MB første gang og virker derefter uden net, hvis der er plads til filerne. Efter en opdatering af appen kan den have brug for nettet igen. Billederne bliver på enheden. Gælder sider, der læses fra nu af; de andre kan genkendes igen.", trialLoading: "Henter den nye tekstgenkendelse …", trialFailed: "Den nye tekstgenkendelse virkede ikke. Den ældre bruges, til appen åbnes igen.", trialLeftOver: "Der lå sider klar fra tidligere. De læses med den ældre tekstgenkendelse. „Genkend teksten igen“ bruger den nye.", noRecognition: "Tekstgenkendelsen kunne ikke hentes. Opret forbindelse til internettet, og prøv igen.", gateNoHold: "Jeg kan ikke holde den nede", gateAsk: "Åbn voksenområdet?", gateOpen: "Åbn",
      editHint: "Tom linje = nyt afsnit. Du kan selv sætte stavelsesgrænser med ·, f.eks. <b>hun·den</b>. Fed skrift: *ord*.",
      noText: "Der blev ikke fundet nogen tekst på denne side.<br>Åbn „Tjek teksten“, og skriv den selv.",
      ocrFailed: "Genkendelsen mislykkedes.",
      pageReady: "Klar", pageChecked: "Tjekket", notSaved: "Ikke gemt", saveAgain: "Gem igen", waiting: "Venter på genkendelse …", recognizing: "Teksten genkendes …", recognizing2: "Teksten tjekkes igen …", loadingCore: "Genkendelsen indlæses …",
      loadingLang: "Sprogdata indlæses …", preparing: "Gøres klar …",
      imgError: "Billedet kunne ikke åbnes.", noSpeech: "Oplæsning understøttes ikke af denne browser.",
      example: "Eksempel", addPages: "Tilføj sider", toStart: "Til forsiden", shelfTitle: "Dine bøger", pagesN: "{n} sider", page1: "1 side", untitled: "Bog uden titel", titlePh: "Bogens titel", editPages: "Rediger sider", done: "Færdig", deleteBook: "Slet bogen", confirmDelete: "Tryk igen for at slette bogen", deletingBook: "Sletter „{title}“ …", bookNotDeleted: "„{title}“ kunne ikke slettes. Bogen er her stadig.", moveLeft: "Flyt til venstre", moveRight: "Flyt til højre", deletePage: "Slet side", pageDeleted: "Siden er slettet", undo: "Fortryd", deleteOnlyPage: "Den eneste side kan ikke slettes. Slet bogen i stedet.", evTitle: "Hvad siger forskningen?", evText: "Det, der hjælper mest, er tidlig, systematisk undervisning i bogstaver og lyde – og en voksen, der lytter, mens barnet læser, hjælper med svære ord og roser indsatsen. Indstillingerne her hjælper mindre.<br><br>Mere afstand mellem bogstaverne giver færre fejl hos nogle børn, men sjældent hurtigere læsning. Korte linjer hjælper nogle børn, men ikke alle. Oplæsning hjælper forståelsen, og at høre en side og så læse den selv gør læsningen mere flydende.<br><br>Farvede stavelser kan hjælpe nogle begyndere lidt, mest ved lange ord. Slå dem fra, når barnet læser flydende.<br><br>Særlige ordblindeskrifter som OpenDyslexic og farvet baggrund har ikke vist nogen effekt i undersøgelser. Brug dem gerne, hvis barnet synes, de er rare, men ikke som behandling. <a href=\"https://github.com/eikrad/laesehjaelper/blob/main/README.da.md#hvad-siger-forskningen\">Kilder</a>", rateLabel: "Oplæsning", rateSlow: "Langsom", rateNormal: "Normal", highlightLabel: "Fremhæv ordene ved oplæsning", highlightOn: "Til", highlightOff: "Fra", highlightHint: "Ordene lyser op, mens de bliver læst. Det har ikke vist sig at hjælpe, men nogle børn kan lide det.", turnLabel: "Efter oplæsning", turnOn: "Din tur", turnOff: "Kun lyt", yourTurn: "Nu er det din tur. Læs siden selv.", again: "Hør igen", linesLabel: "Linjer", linesNormal: "Normale", linesShort: "Korte", linesHint: "Korte linjer med få ord hjælper nogle børn. Gælder kun, når teksten vises alene.", reader: "Læser", reader1: "Læser 1", addReader: "Tilføj", newReaderPh: "Navn på ny læser", removeReader: "Slet læser", confirmReader: "Tryk igen for at slette", readerHint: "Hver læser har sine egne indstillinger for skrift, afstand, stavelser og oplæsning.", sylWordsAll: "Alle ord", sylWordsLong: "Kun lange ord", sylHint: "Farvede stavelser starter slået fra. Slå dem til, hvis de hjælper barnet, og fra igen, når det læser flydende.", togetherLabel: "Læs sammen", togetherOn: "Til", togetherOff: "Fra", togetherHint: "Viser et par åbne spørgsmål til den voksne, der læser med. Ikke en quiz – lad barnet fortælle.", togetherTitle: "Snak om siden", ownQ: "Eget spørgsmål", ownQPh: "Skriv et spørgsmål til denne side", save: "Gem", moveBoxes: "Flyt tekstfelter", moveDone: "Færdig med at flytte", resetPlace: "Nulstil placering", moveHint: "Træk i et felt for at flytte det, eller i hjørnet for at ændre størrelsen.", morf: "Orddele", morfOnlyDa: "Orddele findes indtil videre kun for dansk.", morfFail: "Ordlisten kunne ikke hentes.", aboutTitle: "Om Læsehjælper og ansvarsfraskrivelse", aboutText: "Læsehjælper er et gratis hobbyprojekt og ikke et færdigt produkt. Tekstgenkendelse og stavelsesdeling laver fejl – tjek derfor altid teksten, før et barn læser den. Appen erstatter ikke undervisning, læsevejledning eller en udredning for ordblindhed.<br><br>Billeder og bøger bliver kun behandlet og gemt på din egen enhed og bliver ikke sendt til nogen server. Bøger er beskyttet af ophavsret: brug kun Læsehjælper til bøger, du selv har adgang til, og kun til privat brug. Del ikke omdannede bøger med andre, medmindre du har rettighederne.<br><br>Brug sker på eget ansvar og uden garanti. Kildekoden er åben: <a href=\"https://github.com/eikrad/laesehjaelper\">github.com/eikrad/laesehjaelper</a>", noStorage: "Bøgerne kan ikke gemmes i denne browser.", cropTitle: "Tilpas siden", cropFound: "Siden er fundet. Træk i hjørnerne, hvis det ikke passer.", cropNone: "Træk hjørnerne hen til sidens kanter.", cropLoading: "Finder siden …", cropStraightening: "Retter siden op …", cropUse: "Brug", cropWhole: "Hele billedet", cropCancel: "Annuller", cropSkip: "Spring billedet over", cropAgain: "Beskær siden igen", ocrAgain: "Genkend teksten igen", cropOf: "Billede {a} af {b}", exportBook: "Gem som e-bog", importBook: "Hent en e-bog (EPUB) fra Læsehjælper", exporting: "Laver e-bogen …", exportFailed: "E-bogen kunne ikke laves. Prøv igen.", exportStopped: "Filen blev ikke lavet, fordi bogen blev lukket eller hentet igen imens.", exported: "E-bogen er gemt: {name}", importFail: "Filen er ikke en e-bog fra Læsehjælper.", importing: "Henter e-bogen …", notReady: "Vent, til alle sider er genkendt.", install: "Installér som app på denne enhed", compare: "Vis den oprindelige tekst", compareOff: "Vis den nye tekst",
    },
    en: {
      forAdults: "For adults", readingSetup: "Reading setup", setupAppearance: "Appearance", setupAids: "Reading aids", setupAudio: "Audio", setupPractice: "Reading together and practice", setupApp: "App and information", setupLanguage: "App language", setupBook: "Book settings", thisBook: "This book", scopeShared: "Changes also apply to other books read with these settings.", scopeOnly: "Reading settings apply only to {name}, in every book. View, the original page, reading together, the parent gate, the choice of text recognition and the app language are shared by all readers.",
      batchCancelled: "Cancelled", batchFinished: "Finished",
      batchCancel: "Cancel after this page", batchProgress: "{completed} attempted · {done} succeeded · {failed} failed · {changed} changed or deleted · {remaining} remaining", batchPage: "Page {n}", batchdone: "Recognised", batchfailed: "Failed; previous content kept", batchchanged: "Skipped: changed or deleted", batchFallback: "No page found; existing crop kept",
      batchTitle: "Recognise the entire book again", batchInclude: "Also recognise manually edited pages again", batchWarning: "This replaces manual text corrections, text positions and phrase boundaries. Older pages without reliable history are protected too.", batchDetect: "Automatically find and straighten the book page again", batchDetectHint: "Uses the stored original photo. If no page is found, the existing crop is kept. A new crop clears excluded areas.", batchPlan: "{n} to process · {manual} protected · {missing} without source photos · {busy} busy", batchStart: "Start recognition",
      regionsTitle: "Exclude areas from text recognition", regionsHint: "Draw a rectangle over each area to skip, or enter its bounds below. The photo is preserved.", regionsBounds: "Bounds as a percentage of the page", regionLeft: "Left (%)", regionTop: "Top (%)", regionRight: "Right (%)", regionBottom: "Bottom (%)", regionAdd: "Add area", regionRemove: "Remove area {n}", regionsClear: "Clear all areas", regionsSave: "Save and recognize again", regionsReread: "The page will be recognized again, replacing manual text corrections on this page. Marked areas remain visible in the photo and are excluded from the reading text.", regionsError: "Enter bounds from 0 to 100 for an area with both width and height.", regionsPreview: "Photo with areas excluded from recognition",
      wordPlaybackLabel: "When you tap a word", wordPlaybackOnce: "Word once", wordPlaybackSyllables: "Word – syllables – word", wordPlaybackHint: "Choose whether to hear individual syllables. The voice may pronounce them differently from the whole word, especially in Danish.",
      phraseEdit: "Mark phrase boundaries", phraseHint: "Choose natural groups of words. Select a line between words to add or remove a boundary. Punctuation and a fixed word count cannot determine every phrase. Save to read in text view.", phraseModel: "Model expressive reading for your child, then try with and without the marks. Browser speech may not follow your phrases. Phrase cues replace short-line wrapping.", phrasePreview: "Preview", phraseAfter: "Boundary after {word}", phraseClear: "Clear all boundaries", phraseShow: "Show phrase cues",
      practicePrev: "Previous word", practiceNext: "Next word", practiceClose: "Close", practiceTitle: "My practice words", practiceLabel: "Practise words from the book", practiceHint: "Turn on to choose words to practise. Correct text recognition errors first. Words stay with this reader on this device and are excluded from e-book exports.", practiceChoose: "Choose whether to save this word for practice.", practiceHear: "Hear the word", practiceSave: "Save practice word", practiceEmpty: "Choose a word in the book and save it for practice.", practiceTry: "Try reading the word. You can get help, then read it in its sentence.", practiceContext: "Show the sentence", practicePage: "Read on the page", practiceUnavailable: "The page has changed or been removed. Save the word again from the corrected text to get a new sentence.", practiceAdult: "For the adult", practiceAdultHint: "Practise letters and sounds together. Keep familiar words for rereading too. You decide when to remove a word.", practiceFamiliar: "Familiar word (adult judgement)", practiceRemove: "Remove practice word",

      tipsTitle: "Tips for reading together", tipsPractice: "Reading skills grow with practice.",
      tipsListen: "Let your child read to you, and listen.", tipsHelp: "Give a hard word time. Help, then read on.",
      tipsCorrect: "Only correct a slip if it changes the meaning.", tipsPraise: "Praise effort rather than fast or perfect reading.",
      tipsTalk: "Talk about the story. Ask: What might happen next?",
      guideQuick: "Follow a line",
      guideLabel: "Line guide", guideRuler: "Reading ruler", guideLine: "One line", guideHint: "Use the arrows or swipe up or down over the line counter.", guidePrev: "Previous line", guideNext: "Next line", guideCount: "Line {a} of {b}",
      licenses: "Licences and fonts",
      pdfBook: "Save as PDF", pdfExporting: "Creating the PDF …", pdfSaved: "PDF saved: {name}", pdfFallback: "PDF saved with OpenDyslexic because the selected font was unavailable: {name}", pdfFailed: "The PDF could not be created. Try again.",
      pageMenu: "Page", moveEarlier: "Move earlier", moveLater: "Move later", takePhoto: "Take a photo", chooseSaved: "Choose saved photos", chooseSavedOne: "Choose a saved photo", insertBefore: "Insert page before", insertAfter: "Insert page after", replacePhoto: "Replace photo", replacePhotoHint: "Replacing a photo also replaces the page’s text and manual corrections. The new photo is used after you accept the crop.",
      brand1: "Læse", brand2: "hjælper", docTitle: "Læsehjælper",
      startTitle: "Make book pages easier to read",
      startOutcome: "Make a page from your child's book easier to read",
      startExplain: "Take a photo of a page. The pictures stay where they are, and the text is set in large, clear letters with more space. You can have the page read aloud and switch on aids such as coloured syllables if they help your child.",
      exampleText: "The little hedgehog lives under a big apple tree.", exampleBefore: "Your photo", exampleAfter: "Ready to read", exampleAlt: "A book page as photographed, and the same page in large, clear letters with more space",
      startPrivacy: "Photos and books stay on this device.", startHelp: "How does it work?", startMore: "Other options",
      dropMain: "Photograph a page",
      newBook: "New book",
      continuePage: "Continue on page {a} of {b}",
      dropSub: "Straight on, in good light, without shadows.",
      bookLangColon: "The book is in", bookLang: "Language of the book", cropLangChange: "Change",
      langDaFlag: "🇩🇰 Danish", langDeFlag: "🇩🇪 German", langDa: "Danish", langDe: "German", langEn: "English",
      demo: "Try a sample", demoSub: "No book needed",
      sampleTitle: "Sample page", sampleCompare: "Compare", samplePhoto: "Book photo", sampleReading: "Reading view", sampleTry: "Try coloured syllables", sampleTryNote: "An optional aid. Only in this sample – saved reading settings stay as they are.", sampleOwn: "Photograph your own page", sampleExit: "Back to the bookshelf",
      prevPage: "Previous page", nextPage: "Next page", endTitle: "The end", endBooks: "Back to your books", endAgain: "Read again from the start", page: "Page", pageOf: "{a} / {b}",
      read: "Read aloud", stop: "Stop", adjust: "Adjust", closeSettings: "Close settings", moreSettings: "More settings", focus: "Reading mode", close: "Close reading mode",
      font: "Font", andika: "Andika (for beginners)", sizeHint: "The book page has no room for larger text. Choose “Text only” for larger text.", size: "Font size", letterSp: "Letter spacing", lineSp: "Line spacing",
      syllables: "Syllables", off: "Off", color: "Colour", arcs: "Arcs", both: "Both",
      sylColors: "Syllable colours", cBlueRed: "Blue and red", cBlueBlack: "Blue and black", cRedBlack: "Red and black", cPurpleGreen: "Purple and green", syl1: "1st syllable", syl2: "2nd syllable", view: "View", viewPage: "Book page", viewText: "Text only", hyph: "Hyphens in the book", hyphNormal: "Normal", hyphBook: "Syllable breaks", hyphHint: "Choose “Syllable breaks” if the book itself splits words with hyphens or dots, e.g. “gar-den” or “gar·den”.",
      background: "Background", bWhite: "White", bCream: "Cream", bYellow: "Yellow", bBlue: "Light blue", bGreen: "Light green",
      original: "Original page", show: "Show", hide: "Hide", origAlt: "Original page",
      editSummary: "Check text", backToBook: "Back to the book", pageText: "Page text", cropShort: "Crop again", checkSkip: "Skip for now", checkNext: "Looks right – next", allChecked: "All pages are checked.", uncheckedN: "{n} pages are not checked yet.", unchecked1: "1 page is not checked yet.", continueChecking: "Continue checking", finishHeading: "What is the book called?", finishHint: "You can leave the title out.", finishRead: "Done – read", saving: "Saving …", checkNotSaved: "Page {n} could not be saved as checked. Please try again.", notReadAgain: "Page {n} could not be read again. It keeps its earlier text.", noBackground: "The page could not be finished. Try “Recognise the text again”.", photoNotReady: "The photo for page {n} could not be saved yet. Tap “Save again”.",
      outdatedTitle: "This book was changed in another tab", outdatedText: "This tab shows an older version. Load the newest one before you go on.", outdatedRefused: "New photos and other changes that were not saved here have to be made again.",
      outdatedCopy: "This text is not saved. Copy what you want to keep before you go on.", refusedOn: "{what}, page {n}", copyText: "Copy the text", textCopied: "Text copied", copyByHand: "The text could not be copied automatically. It is selected so you can copy it yourself.",
      loadNewest: "Load the newest version", bookNotLoaded: "The book could not be loaded. Try again.", bookGoneTitle: "This book was deleted in another tab", bookGoneText: "Changes from this tab cannot be saved. New photos have to be added again to another book.",
      bookTools: "Book tools", editBook: "Edit book", bookMenu: "Book", readBook: "Back to reading", correctPage: "Correct this page", parentGate: "Parent gate", gateOn: "On", gateOff: "Off", holdToEdit: "Hold for two seconds to open the adult area.", gateHint: "Prevents accidental taps. This is not a security lock.", trialSet: "New text recognition", trialHint: "Often reads more words correctly than the older one, which is used when this is off. Downloads about 14 MB the first time and then works offline, if there is room to save the files. After an app update it may need the internet once more. Photos stay on the device. Applies to pages read from now on; the others can be recognised again.", trialLoading: "Loading the new text recognition …", trialFailed: "The new text recognition did not work. The older one is used until the app is opened again.", trialLeftOver: "Some pages were still waiting from before. They are read with the older text recognition. “Recognise the text again” uses the new one.", noRecognition: "The text recognition could not be loaded. Connect to the internet and try again.", gateNoHold: "I can't hold it down", gateAsk: "Open the adult area?", gateOpen: "Open",
      editHint: "Empty line = new paragraph. Set your own syllable breaks with ·, e.g. <b>gar·den</b>. Bold: *word*.",
      noText: "No text was found on this page.<br>Open “Check text” and type it in yourself.",
      ocrFailed: "Recognition failed.",
      pageReady: "Ready", pageChecked: "Checked", notSaved: "Not saved", saveAgain: "Save again", waiting: "Waiting for recognition …", recognizing: "Recognising text …", recognizing2: "Double-checking the text …", loadingCore: "Loading text recognition …",
      loadingLang: "Loading language data …", preparing: "Getting ready …",
      imgError: "The photo could not be opened.", noSpeech: "Reading aloud is not supported in this browser.",
      example: "Sample", addPages: "Add pages", toStart: "Back to start", shelfTitle: "Your books", pagesN: "{n} pages", page1: "1 page", untitled: "Untitled book", titlePh: "Book title", editPages: "Edit pages", done: "Done", deleteBook: "Delete book", confirmDelete: "Tap again to delete the book", deletingBook: "Deleting “{title}” …", bookNotDeleted: "“{title}” could not be deleted. The book is still here.", moveLeft: "Move left", moveRight: "Move right", deletePage: "Delete page", pageDeleted: "Page deleted", undo: "Undo", deleteOnlyPage: "The only page can't be deleted. Delete the book instead.", evTitle: "What does the research say?", evText: "What helps most is early, systematic teaching of letters and sounds – and an adult who listens while your child reads, helps with hard words and praises effort. The settings here help less.<br><br>More space between letters reduces errors for some children, but rarely makes reading faster. Short lines help some children, but not all. Reading aloud helps comprehension, and listening to a page and then reading it yourself makes reading more fluent.<br><br>Coloured syllables may help some beginners a little, mainly with long words. Switch them off once reading is fluent.<br><br>Special dyslexia fonts such as OpenDyslexic and coloured backgrounds have shown no effect in studies. Use them if your child finds them pleasant, but not as a treatment. <a href=\"https://github.com/eikrad/laesehjaelper/blob/main/README.md#what-does-the-research-say\">Sources</a>", rateLabel: "Reading aloud", rateSlow: "Slow", rateNormal: "Normal", highlightLabel: "Highlight words when reading aloud", highlightOn: "On", highlightOff: "Off", highlightHint: "Words light up as they are read. This has not been shown to help, but some children like it.", turnLabel: "After reading aloud", turnOn: "Your turn", turnOff: "Just listen", yourTurn: "Now it's your turn. Read the page yourself.", again: "Listen again", linesLabel: "Lines", linesNormal: "Normal", linesShort: "Short", linesHint: "Short lines with a few words help some children. Only applies when the text is shown on its own.", reader: "Reader", reader1: "Reader 1", addReader: "Add", newReaderPh: "Name of new reader", removeReader: "Delete reader", confirmReader: "Tap again to delete", readerHint: "Each reader has their own settings for font, spacing, syllables and reading aloud.", sylWordsAll: "All words", sylWordsLong: "Long words only", sylHint: "Syllable colours start switched off. Turn them on if they help your child, and off again once reading is fluent.", togetherLabel: "Read together", togetherOn: "On", togetherOff: "Off", togetherHint: "Shows a few open questions for the adult reading along. Not a quiz – let the child do the talking.", togetherTitle: "Talk about the page", ownQ: "Own question", ownQPh: "Write a question for this page", save: "Save", moveBoxes: "Move text boxes", moveDone: "Done moving", resetPlace: "Reset position", moveHint: "Drag a box to move it, or drag its corner to resize it.", morf: "Word parts", morfOnlyDa: "Word parts are only available for Danish so far.", morfFail: "The word list could not be loaded.", aboutTitle: "About Læsehjælper and disclaimer", aboutText: "Læsehjælper is a free hobby project, not a finished product. Text recognition and syllable splitting make mistakes, so always check the text before a child reads it. The app does not replace teaching, reading support or a dyslexia assessment.<br><br>Photos and books are processed and stored only on your own device and are never sent to a server. Books are protected by copyright: only use Læsehjælper for books you have access to, and only for private use. Do not share converted books unless you hold the rights.<br><br>Use at your own risk and without warranty. The source code is open: <a href=\"https://github.com/eikrad/laesehjaelper\">github.com/eikrad/laesehjaelper</a>", noStorage: "Books cannot be saved in this browser.", cropTitle: "Adjust the page", cropFound: "Page found. Drag the corners if it doesn't fit.", cropNone: "Drag the corners to the edges of the page.", cropLoading: "Looking for the page …", cropStraightening: "Straightening the page …", cropUse: "Use", cropWhole: "Whole photo", cropCancel: "Cancel", cropSkip: "Skip this photo", cropAgain: "Crop the page again", ocrAgain: "Recognise the text again", cropOf: "Photo {a} of {b}", exportBook: "Save as e-book", importBook: "Open a Læsehjælper e-book (EPUB)", exporting: "Creating the e-book …", exportFailed: "The e-book could not be created. Try again.", exportStopped: "The file was not created because the book was closed or loaded again meanwhile.", exported: "E-book saved: {name}", importFail: "This file is not a Læsehjælper e-book.", importing: "Loading the e-book …", notReady: "Wait until all pages have been recognised.", install: "Install as an app on this device", compare: "Show the original text", compareOff: "Show the new text",
    },
    de: {
      forAdults: "Für Erwachsene", readingSetup: "Leseeinstellungen", setupAppearance: "Aussehen", setupAids: "Lesehilfen", setupAudio: "Vorlesen", setupPractice: "Gemeinsam lesen und üben", setupApp: "App und Informationen", setupLanguage: "App-Sprache", setupBook: "Bucheinstellungen", thisBook: "Dieses Buch", scopeShared: "Änderungen gelten auch für andere Bücher, die mit diesen Einstellungen gelesen werden.", scopeOnly: "Ansicht, Originalseite, gemeinsames Lesen, Elternschutz, die Wahl der Texterkennung und App-Sprache sind für alle Leser gleich. Alles andere gilt nur für {name}, in allen Büchern.",
      batchCancelled: "Abgebrochen", batchFinished: "Abgeschlossen",
      batchCancel: "Nach dieser Seite abbrechen", batchProgress: "{completed} versucht · {done} erfolgreich · {failed} fehlgeschlagen · {changed} geändert oder gelöscht · {remaining} verbleibend", batchPage: "Seite {n}", batchdone: "Erkannt", batchfailed: "Fehlgeschlagen; bisheriger Inhalt erhalten", batchchanged: "Übersprungen: geändert oder gelöscht", batchFallback: "Keine Seite gefunden; bisheriger Zuschnitt erhalten",
      batchTitle: "Gesamtes Buch neu erkennen", batchInclude: "Auch manuell bearbeitete Seiten neu erkennen", batchWarning: "Dies ersetzt manuelle Textkorrekturen, Textpositionen und Satzmarkierungen. Ältere Seiten ohne verlässlichen Verlauf werden ebenfalls geschützt.", batchDetect: "Buchseite automatisch neu finden und gerade richten", batchDetectHint: "Verwendet das gespeicherte Originalfoto. Wird keine Seite gefunden, bleibt der bisherige Zuschnitt erhalten. Ein neuer Zuschnitt entfernt ausgeschlossene Bereiche.", batchPlan: "{n} zu bearbeiten · {manual} geschützt · {missing} ohne Originalfoto · {busy} in Bearbeitung", batchStart: "Erkennung starten",
      regionsTitle: "Bereiche von der Erkennung ausschließen", regionsHint: "Ziehe ein Rechteck über jeden Bereich, der nicht gelesen werden soll, oder gib unten die Grenzen ein. Das Foto bleibt erhalten.", regionsBounds: "Grenzen in Prozent der Seite", regionLeft: "Links (%)", regionTop: "Oben (%)", regionRight: "Rechts (%)", regionBottom: "Unten (%)", regionAdd: "Bereich hinzufügen", regionRemove: "Bereich {n} entfernen", regionsClear: "Alle Bereiche entfernen", regionsSave: "Speichern und neu erkennen", regionsReread: "Die Seite wird neu erkannt. Manuelle Textkorrekturen auf dieser Seite werden ersetzt. Markierte Bereiche bleiben im Foto sichtbar und werden nicht in den Lesetext übernommen.", regionsError: "Gib Grenzen von 0 bis 100 für einen Bereich mit Breite und Höhe ein.", regionsPreview: "Foto mit von der Erkennung ausgeschlossenen Bereichen",
      wordPlaybackLabel: "Beim Antippen eines Wortes", wordPlaybackOnce: "Wort einmal", wordPlaybackSyllables: "Wort – Silben – Wort", wordPlaybackHint: "Wähle, ob Silben einzeln vorgelesen werden. Die Stimme kann sie anders aussprechen als im ganzen Wort, besonders auf Dänisch.",
      phraseEdit: "Sinngruppen markieren", phraseHint: "Wähle natürliche Wortgruppen. Tippe einen Strich zwischen Wörtern an, um eine Grenze zu setzen oder zu entfernen. Satzzeichen und eine feste Wortzahl bestimmen nicht alle Gruppen. Speichern öffnet die Textansicht.", phraseModel: "Lies deinem Kind ausdrucksvoll vor und übt dann mit und ohne Markierungen. Die Browserstimme folgt deinen Sinngruppen möglicherweise nicht. Markierungen ersetzen den kurzen Zeilenumbruch.", phrasePreview: "Vorschau", phraseAfter: "Grenze nach {word}", phraseClear: "Alle Grenzen entfernen", phraseShow: "Sinngruppen zeigen",
      practicePrev: "Vorheriges Wort", practiceNext: "Nächstes Wort", practiceClose: "Schließen", practiceTitle: "Meine Übungswörter", practiceLabel: "Wörter aus dem Buch üben", practiceHint: "Einschalten, um Übungswörter auszuwählen. Zuerst Texterkennungsfehler berichtigen. Die Wörter bleiben für diesen Leser auf dem Gerät und werden nicht ins E-Book exportiert.", practiceChoose: "Entscheide selbst, ob du dieses Wort zum Üben speichern möchtest.", practiceHear: "Wort hören", practiceSave: "Übungswort speichern", practiceEmpty: "Wähle ein Wort im Buch und speichere es zum Üben.", practiceTry: "Versuche, das Wort zu lesen. Du kannst Hilfe bekommen und es danach im Satz lesen.", practiceContext: "Satz zeigen", practicePage: "Auf der Seite lesen", practiceUnavailable: "Die Seite wurde geändert oder entfernt. Speichere das Wort erneut aus dem berichtigten Text, um einen neuen Satz zu bekommen.", practiceAdult: "Für Erwachsene", practiceAdultHint: "Übt Buchstaben und Laute gemeinsam. Bekannte Wörter dürfen zum Wiederlesen bleiben. Du entscheidest, wann ein Wort entfernt wird.", practiceFamiliar: "Bekanntes Wort (Einschätzung eines Erwachsenen)", practiceRemove: "Übungswort entfernen",

      tipsTitle: "Tipps zum gemeinsamen Lesen", tipsPractice: "Lesen wird durch Üben besser.",
      tipsListen: "Lass dein Kind dir vorlesen, und höre zu.", tipsHelp: "Gib bei einem schweren Wort Zeit. Hilf und lest weiter.",
      tipsCorrect: "Verbessere einen Lesefehler nur, wenn er den Sinn verändert.", tipsPraise: "Lobe die Mühe statt schnelles oder fehlerfreies Lesen.",
      tipsTalk: "Sprecht über die Geschichte. Frage etwa: Was könnte als Nächstes passieren?",
      guideQuick: "Zeile folgen",
      guideLabel: "Zeilenhilfe", guideRuler: "Leselineal", guideLine: "Eine Zeile", guideHint: "Nutze die Pfeile oder wische über die Zeilenanzeige nach oben oder unten.", guidePrev: "Vorherige Zeile", guideNext: "Nächste Zeile", guideCount: "Zeile {a} von {b}",
      licenses: "Lizenzen und Schriften",
      pdfBook: "Als PDF speichern", pdfExporting: "PDF wird erstellt …", pdfSaved: "PDF gespeichert: {name}", pdfFallback: "PDF mit OpenDyslexic gespeichert, da die gewählte Schrift nicht verfügbar war: {name}", pdfFailed: "Das PDF konnte nicht erstellt werden. Versuche es erneut.",
      pageMenu: "Seite", moveEarlier: "Nach vorne", moveLater: "Nach hinten", takePhoto: "Foto aufnehmen", chooseSaved: "Gespeicherte Fotos wählen", chooseSavedOne: "Ein gespeichertes Foto wählen", insertBefore: "Seite davor einfügen", insertAfter: "Seite danach einfügen", replacePhoto: "Foto ersetzen", replacePhotoHint: "Beim Ersetzen eines Fotos gehen die bisherigen Textkorrekturen verloren. Übernommen wird das neue Foto erst nach dem Bestätigen des Zuschnitts.",
      brand1: "Lese", brand2: "helfer", docTitle: "Lesehelfer",
      startTitle: "Buchseiten leichter lesbar machen",
      startOutcome: "Mach eine Seite aus dem Buch deines Kindes leichter lesbar",
      startExplain: "Fotografiere eine Seite. Die Bilder bleiben, wo sie sind, und der Text wird in großer, klarer Schrift mit mehr Abstand gesetzt. Du kannst dir die Seite vorlesen lassen und Hilfen wie farbige Silben selbst einschalten, wenn sie deinem Kind helfen.",
      exampleText: "Der kleine Igel wohnt unter einem großen Apfelbaum.", exampleBefore: "Dein Foto", exampleAfter: "Bereit zum Lesen", exampleAlt: "Eine Buchseite als Foto und dieselbe Seite in großer, klarer Schrift mit mehr Abstand",
      startPrivacy: "Fotos und Bücher bleiben auf diesem Gerät.", startHelp: "Wie funktioniert das?", startMore: "Weitere Möglichkeiten",
      dropMain: "Eine Seite fotografieren",
      newBook: "Neues Buch",
      continuePage: "Auf Seite {a} von {b} weiterlesen",
      dropSub: "Gerade von oben und hell, ohne Schatten.",
      bookLangColon: "Das Buch ist auf", bookLang: "Sprache des Buchs", cropLangChange: "Ändern",
      langDaFlag: "🇩🇰 Dänisch", langDeFlag: "🇩🇪 Deutsch", langDa: "Dänisch", langDe: "Deutsch", langEn: "Englisch",
      demo: "Beispiel ausprobieren", demoSub: "Ganz ohne Buch",
      sampleTitle: "Beispielseite", sampleCompare: "Vergleichen", samplePhoto: "Foto vom Buch", sampleReading: "Leseansicht", sampleTry: "Farbige Silben ausprobieren", sampleTryNote: "Eine freiwillige Hilfe. Nur in diesem Beispiel – gespeicherte Leseeinstellungen bleiben, wie sie sind.", sampleOwn: "Eigene Seite fotografieren", sampleExit: "Zurück zum Bücherregal",
      prevPage: "Vorherige Seite", nextPage: "Nächste Seite", endTitle: "Ende", endBooks: "Zurück zu deinen Büchern", endAgain: "Noch mal von vorn lesen", page: "Seite", pageOf: "{a} / {b}",
      read: "Vorlesen", stop: "Stopp", adjust: "Anpassen", closeSettings: "Einstellungen schließen", moreSettings: "Weitere Einstellungen", focus: "Lesemodus", close: "Lesemodus schließen",
      font: "Schrift", andika: "Andika (für Leseanfänger)", sizeHint: "Auf der Buchseite ist kein Platz für größere Schrift. Wähle „Nur Text“ für größere Schrift.", size: "Schriftgröße", letterSp: "Buchstabenabstand", lineSp: "Zeilenabstand",
      syllables: "Silben", off: "Aus", color: "Farbe", arcs: "Bögen", both: "Beides",
      sylColors: "Silbenfarben", cBlueRed: "Blau und Rot", cBlueBlack: "Blau und Schwarz", cRedBlack: "Rot und Schwarz", cPurpleGreen: "Lila und Grün", syl1: "1. Silbe", syl2: "2. Silbe", view: "Ansicht", viewPage: "Buchseite", viewText: "Nur Text", hyph: "Bindestriche im Buch", hyphNormal: "Normal", hyphBook: "Silbentrennung", hyphHint: "„Silbentrennung“ wählen, wenn das Buch Wörter selbst mit Bindestrich oder Punkt trennt, z. B. „Scho-ko-la-de“ oder „Scho·ko·la·de“.",
      background: "Hintergrund", bWhite: "Weiß", bCream: "Creme", bYellow: "Gelb", bBlue: "Hellblau", bGreen: "Hellgrün",
      original: "Originalseite", show: "Zeigen", hide: "Verbergen", origAlt: "Originalseite",
      editSummary: "Text prüfen", backToBook: "Zurück zum Buch", pageText: "Text der Seite", cropShort: "Neu zuschneiden", checkSkip: "Überspringen", checkNext: "Stimmt – weiter", allChecked: "Alle Seiten sind geprüft.", uncheckedN: "{n} Seiten sind noch nicht geprüft.", unchecked1: "1 Seite ist noch nicht geprüft.", continueChecking: "Weiter prüfen", finishHeading: "Wie heißt das Buch?", finishHint: "Du kannst den Titel auch weglassen.", finishRead: "Fertig – lesen", saving: "Wird gespeichert …", checkNotSaved: "Seite {n} konnte nicht als geprüft gespeichert werden. Bitte versuche es noch einmal.", notReadAgain: "Seite {n} konnte nicht noch einmal gelesen werden. Sie behält ihren bisherigen Text.", noBackground: "Die Seite konnte nicht fertiggestellt werden. Versuche „Text neu erkennen“.", photoNotReady: "Das Foto für Seite {n} konnte noch nicht gespeichert werden. Tippe auf „Erneut speichern“.",
      outdatedTitle: "Dieses Buch wurde in einem anderen Tab geändert", outdatedText: "Dieser Tab zeigt eine ältere Fassung. Lade die neueste, bevor du weitermachst.", outdatedRefused: "Neue Fotos und andere Änderungen, die hier nicht gespeichert wurden, musst du noch einmal machen.",
      outdatedCopy: "Dieser Text ist nicht gespeichert. Kopiere, was du behalten möchtest, bevor du weitermachst.", refusedOn: "{what}, Seite {n}", copyText: "Text kopieren", textCopied: "Text kopiert", copyByHand: "Der Text konnte nicht automatisch kopiert werden. Er ist markiert, damit du ihn selbst kopieren kannst.",
      loadNewest: "Neueste Fassung laden", bookNotLoaded: "Das Buch konnte nicht geladen werden. Versuch es noch einmal.", bookGoneTitle: "Dieses Buch wurde in einem anderen Tab gelöscht", bookGoneText: "Änderungen aus diesem Tab können nicht gespeichert werden. Neue Fotos musst du in einem anderen Buch noch einmal hinzufügen.",
      bookTools: "Buchwerkzeuge", editBook: "Buch bearbeiten", bookMenu: "Buch", readBook: "Zurück zum Lesen", correctPage: "Diese Seite korrigieren", parentGate: "Elternschutz", gateOn: "An", gateOff: "Aus", holdToEdit: "Zum Öffnen des Erwachsenenbereichs die Taste zwei Sekunden gedrückt halten.", gateHint: "Verhindert versehentliches Tippen. Dies ist keine Sicherheitssperre.", trialSet: "Neue Texterkennung", trialHint: "Liest oft mehr Wörter richtig als die ältere, die verwendet wird, wenn sie aus ist. Lädt beim ersten Mal etwa 14 MB und funktioniert danach ohne Internet, wenn genug Platz für die Dateien ist. Nach einem Update der App braucht sie vielleicht noch einmal Internet. Die Fotos bleiben auf dem Gerät. Gilt für Seiten, die ab jetzt gelesen werden; die anderen können neu erkannt werden.", trialLoading: "Neue Texterkennung wird geladen …", trialFailed: "Die neue Texterkennung hat nicht funktioniert. Bis zum nächsten Öffnen der App wird die ältere verwendet.", trialLeftOver: "Einige Seiten warteten noch von vorher. Sie werden mit der älteren Texterkennung gelesen. „Text neu erkennen“ verwendet die neue.", noRecognition: "Die Texterkennung konnte nicht geladen werden. Stelle eine Internetverbindung her und versuche es noch einmal.", gateNoHold: "Ich kann nicht gedrückt halten", gateAsk: "Erwachsenenbereich öffnen?", gateOpen: "Öffnen",
      editHint: "Leere Zeile = neuer Absatz. Eigene Silbengrenzen mit · setzen, z.&nbsp;B. <b>O·ma</b>. Fett: *Wort*.",
      noText: "Auf dieser Seite wurde kein Text gefunden.<br>Öffne „Text prüfen“ und tippe ihn selbst ein.",
      ocrFailed: "Die Erkennung hat nicht geklappt.",
      pageReady: "Bereit", pageChecked: "Geprüft", notSaved: "Nicht gespeichert", saveAgain: "Erneut speichern", waiting: "Wartet auf Erkennung …", recognizing: "Text wird erkannt …", recognizing2: "Text wird noch einmal geprüft …", loadingCore: "Erkennung wird geladen …",
      loadingLang: "Sprachdaten werden geladen …", preparing: "Wird vorbereitet …",
      imgError: "Bild konnte nicht geöffnet werden.", noSpeech: "Vorlesen wird von diesem Browser nicht unterstützt.",
      example: "Beispiel", addPages: "Seiten hinzufügen", toStart: "Zur Startseite", shelfTitle: "Deine Bücher", pagesN: "{n} Seiten", page1: "1 Seite", untitled: "Buch ohne Titel", titlePh: "Titel des Buchs", editPages: "Seiten bearbeiten", done: "Fertig", deleteBook: "Buch löschen", confirmDelete: "Zum Löschen noch einmal tippen", deletingBook: "„{title}“ wird gelöscht …", bookNotDeleted: "„{title}“ konnte nicht gelöscht werden. Das Buch ist noch da.", moveLeft: "Nach links", moveRight: "Nach rechts", deletePage: "Seite löschen", pageDeleted: "Seite gelöscht", undo: "Rückgängig", deleteOnlyPage: "Die einzige Seite lässt sich nicht löschen. Lösche stattdessen das Buch.", evTitle: "Was sagt die Forschung?", evText: "Am meisten hilft frühes, systematisches Üben von Buchstaben und Lauten – und ein Erwachsener, der zuhört, während dein Kind liest, bei schweren Wörtern hilft und die Mühe lobt. Die Einstellungen hier helfen weniger.<br><br>Mehr Abstand zwischen den Buchstaben verringert bei manchen Kindern die Fehler, macht das Lesen aber selten schneller. Kurze Zeilen helfen manchen Kindern, aber nicht allen. Vorlesen hilft beim Verstehen, und eine Seite erst zu hören und dann selbst zu lesen macht das Lesen flüssiger.<br><br>Farbige Silben können manchen Leseanfängern ein wenig helfen, vor allem bei langen Wörtern. Schalte sie ab, sobald dein Kind flüssig liest.<br><br>Spezielle Legasthenie-Schriften wie OpenDyslexic und farbige Hintergründe haben in Studien keine Wirkung gezeigt. Nutze sie gern, wenn dein Kind sie angenehm findet, aber nicht als Behandlung. <a href=\"https://github.com/eikrad/laesehjaelper/blob/main/README.de.md#was-sagt-die-forschung\">Quellen</a>", rateLabel: "Vorlesen", rateSlow: "Langsam", rateNormal: "Normal", highlightLabel: "Wörter beim Vorlesen hervorheben", highlightOn: "An", highlightOff: "Aus", highlightHint: "Die Wörter leuchten auf, während sie vorgelesen werden. Ein Nutzen ist nicht belegt, aber manche Kinder mögen es.", turnLabel: "Nach dem Vorlesen", turnOn: "Du bist dran", turnOff: "Nur zuhören", yourTurn: "Jetzt bist du dran. Lies die Seite selbst.", again: "Noch mal hören", linesLabel: "Zeilen", linesNormal: "Normal", linesShort: "Kurz", linesHint: "Kurze Zeilen mit wenigen Wörtern helfen manchen Kindern. Gilt nur, wenn der Text allein angezeigt wird.", reader: "Leser", reader1: "Leser 1", addReader: "Hinzufügen", newReaderPh: "Name des neuen Lesers", removeReader: "Leser löschen", confirmReader: "Zum Löschen noch einmal tippen", readerHint: "Jeder Leser hat eigene Einstellungen für Schrift, Abstände, Silben und Vorlesen.", sylWordsAll: "Alle Wörter", sylWordsLong: "Nur lange Wörter", sylHint: "Farbige Silben sind zu Beginn aus. Schalte sie ein, wenn sie deinem Kind helfen, und wieder aus, sobald es flüssig liest.", togetherLabel: "Gemeinsam lesen", togetherOn: "An", togetherOff: "Aus", togetherHint: "Zeigt ein paar offene Fragen für den Erwachsenen, der mitliest. Kein Quiz – lass das Kind erzählen.", togetherTitle: "Sprecht über die Seite", ownQ: "Eigene Frage", ownQPh: "Frage zu dieser Seite schreiben", save: "Speichern", moveBoxes: "Textfelder verschieben", moveDone: "Verschieben beenden", resetPlace: "Position zurücksetzen", moveHint: "Zieh ein Feld, um es zu verschieben, oder an seiner Ecke, um die Größe zu ändern.", morf: "Wortteile", morfOnlyDa: "Wortteile gibt es bisher nur für Dänisch.", morfFail: "Die Wortliste konnte nicht geladen werden.", aboutTitle: "Über Læsehjælper und Haftungsausschluss", aboutText: "Læsehjælper ist ein kostenloses Hobbyprojekt und kein fertiges Produkt. Texterkennung und Silbentrennung machen Fehler – prüfe den Text deshalb immer, bevor ein Kind ihn liest. Die App ersetzt keinen Unterricht, keine Leseförderung und keine Diagnostik bei Legasthenie.<br><br>Fotos und Bücher werden nur auf deinem eigenen Gerät verarbeitet und gespeichert und an keinen Server geschickt. Bücher sind urheberrechtlich geschützt: Nutze Læsehjælper nur für Bücher, auf die du selbst Zugriff hast, und nur privat. Gib umgewandelte Bücher nicht weiter, außer du hast die Rechte dazu.<br><br>Nutzung auf eigene Verantwortung und ohne Gewähr. Der Quellcode ist offen: <a href=\"https://github.com/eikrad/laesehjaelper\">github.com/eikrad/laesehjaelper</a>", noStorage: "In diesem Browser können keine Bücher gespeichert werden.", cropTitle: "Seite zuschneiden", cropFound: "Seite gefunden. Zieh an den Ecken, falls es nicht passt.", cropNone: "Zieh die Ecken an die Ränder der Seite.", cropLoading: "Seite wird gesucht …", cropStraightening: "Seite wird entzerrt …", cropUse: "Übernehmen", cropWhole: "Ganzes Bild", cropCancel: "Abbrechen", cropSkip: "Bild überspringen", cropAgain: "Seite neu zuschneiden", ocrAgain: "Text neu erkennen", cropOf: "Bild {a} von {b}", exportBook: "Als E-Book speichern", importBook: "E-Book (EPUB) aus Læsehjælper laden", exporting: "E-Book wird erstellt …", exportFailed: "Das E-Book konnte nicht erstellt werden. Versuche es erneut.", exportStopped: "Die Datei wurde nicht erstellt, weil das Buch inzwischen geschlossen oder neu geladen wurde.", exported: "E-Book gespeichert: {name}", importFail: "Die Datei ist kein E-Book aus Læsehjælper.", importing: "E-Book wird geladen …", notReady: "Warte, bis alle Seiten erkannt sind.", install: "Als App auf diesem Gerät installieren", compare: "Originaltext anzeigen", compareOff: "Neuen Text anzeigen",
    },
  };
  const t = (k: string, vars: Record<string, string | number> = {}): string =>
    (T[S.ui] || T.da)[k]?.replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v])) ?? k;
  try { prof = initProfiles(localStorage.getItem(PROFILES), S, t("reader1")); } catch { prof = initProfiles(null, S, t("reader1")); }

  // ---------- Profiles (reading settings for each child) ----------
  function renderProfiles() {
    if (!prof) return;
    const sel = $<HTMLSelectElement>("profileSel");
    sel.innerHTML = "";
    for (const p of prof.list) { const o = document.createElement("option"); o.value = p.id; o.textContent = p.name; sel.append(o); }
    sel.value = prof.active;
    const del = $<HTMLButtonElement>("profileDel");
    del.hidden = prof.list.length <= 1; del.classList.remove("armed"); del.textContent = t("removeReader");
    renderScope();
  }
  /**
   * Say in reading setup who a change affects: the named reader, or every book read with these settings (#267).
   * With a named reader, the note also names the settings in this panel that are not in PROFILE_KEYS
   * (view, original page, reading together, parent gate, app language): all readers share them.
   */
  function renderScope() {
    const el = $("setupScope"), name = activeReaderName(prof!, Object.values(T).map(strings => strings.reader1));
    if (name === null) { el.textContent = t("scopeShared"); return; }
    const who = document.createElement("strong");
    who.textContent = `${t("reader")}: ${name}`;
    el.replaceChildren(who, " ", t("scopeOnly", { name }));
  }
  function profileChanged() { applySettings(); renderProfiles(); if (pages[cur]) render(); }
  $<HTMLSelectElement>("profileSel").onchange = e => { prof = switchProfile(prof!, val(e), S); profileChanged(); };
  $<HTMLButtonElement>("profileAdd").onclick = () => {
    const inp = $<HTMLInputElement>("profileName"); const name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    prof = addProfile(prof!, name, S, { guideLast: defaults.guideLast, mode: defaults.mode, highlight: defaults.highlight, guide: defaults.guide, practice: defaults.practice, phrases: defaults.phrases, wordPlayback: defaults.wordPlayback }); inp.value = ""; profileChanged();
  };
  $<HTMLInputElement>("profileName").onkeydown = e => { if (e.key === "Enter") $<HTMLButtonElement>("profileAdd").click(); };
  $<HTMLButtonElement>("profileDel").onclick = () => {
    const b = $<HTMLButtonElement>("profileDel");
    if (!b.classList.contains("armed")) { b.classList.add("armed"); b.textContent = t("confirmReader"); return; }
    practice.forget("reader", prof!.active);
    prof = removeProfile(prof!, prof!.active, S); profileChanged();
  };

  const icon = (n: string) => `<svg class="i"><use href="#i-${n}"/></svg>`;
  function setReadBtn() { $<HTMLButtonElement>("readBtn").innerHTML = icon(reading ? "stop" : "speak") + `<span>${t(reading ? "stop" : "read")}</span>`; }
  let comparing = false;   // Show the original page instead of the new text to check recognition.
  function setCompareBtn() {
    const b = $<HTMLButtonElement>("compareBtn");
    b.classList.toggle("on", comparing);
    b.title = t(comparing ? "compareOff" : "compare"); b.setAttribute("aria-label", b.title);
  }
  function setFocusBtn() {
    const on = document.body.classList.contains("focus");
    $<HTMLButtonElement>("focusBtn").innerHTML = icon(on ? "close" : "focus");
    $<HTMLButtonElement>("focusBtn").setAttribute("aria-label", t(on ? "close" : "focus")); $<HTMLButtonElement>("focusBtn").title = t(on ? "close" : "focus");
  }
  function applyTexts() {
    document.documentElement.lang = S.ui;
    document.title = t("docTitle");
    document.querySelectorAll<HTMLElement>("[data-t]").forEach(el => { el.textContent = t(el.dataset.t!); });
    document.querySelectorAll<HTMLElement>("[data-th]").forEach(el => { el.innerHTML = t(el.dataset.th!); });
    document.querySelectorAll<HTMLElement>("[data-ta]").forEach(el => { el.setAttribute("aria-label", t(el.dataset.ta!)); el.title = t(el.dataset.ta!); });
    $<HTMLImageElement>("origImg").alt = t("origAlt");
    setReadBtn(); setFocusBtn(); setCompareBtn(); renderProfiles();
    document.querySelectorAll<HTMLInputElement>("[data-tp]").forEach(el => { el.placeholder = t(el.dataset.tp!); });
    if (!$("start").hidden) renderShelf();
    if (pages.length) render();
  }

  const CHOICES: [string, ChoiceKey][] = [["wordPlaybackSet", "wordPlayback"], ["practiceSet", "practice"], ["guideSet", "guide"], ["gateSet", "gate"], ["mode", "mode"], ["sylWordsSet", "sylWords"], ["highlightSet", "highlight"], ["colors", "colors"], ["bg", "bg"], ["origToggle", "orig"], ["langStart", "lang"], ["langSet", "lang"], ["uiLang", "ui"], ["viewSet", "view"], ["hyphSet", "hyph"], ["rateSet", "rate"], ["turnSet", "turn"], ["linesSet", "lines"], ["togetherSet", "together"]];
  function applySettings() {
    if (S.guide === "ruler" || S.guide === "line") S.guideLast = S.guide;
    const guideButton = $<HTMLButtonElement>("guideBtn");
    guideButton.disabled = view !== "read" || pages[cur]?.status !== "done" || !$("reader").querySelector(".w") || comparing;
    guideButton.setAttribute("aria-pressed", String(S.guide !== "aus"));
    guideButton.classList.toggle("on", S.guide !== "aus");
    const r = document.documentElement.style;
    r.setProperty("--font", S.font);
    r.setProperty("--size", S.size + "px");
    r.setProperty("--ls", S.ls + "em");
    r.setProperty("--ws", wordSpacing(S.ls, WORD_BASE_FLOW) + "em");
    r.setProperty("--ws-box", wordSpacing(S.ls, WORD_BASE_BOX) + "em");
    r.setProperty("--lh", String(S.lh));
    r.setProperty("--lh-box", String(boxLineHeight(S.lh)));
    const [c0, c1] = S.colors.split(",");
    r.setProperty("--s0", c0); r.setProperty("--s1", c1);
    $in("c0").value = c0; $in("c1").value = c1;
    r.setProperty("--page-bg", S.bg);
    const rd = $("reader"), mode = shownMode();
    rd.classList.toggle("mode-farbe", showsColours(mode));
    rd.classList.toggle("mode-boegen", mode === "boegen" || mode === "beides");
    rd.classList.toggle("mode-morf", mode === "morf");
    $("sylWordsSet").hidden = !["farbe", "boegen", "beides"].includes(S.mode);
    $<HTMLSelectElement>("font").value = S.font; $in("size").value = String(S.size); $in("ls").value = String(S.ls); $in("lh").value = String(S.lh);
    for (const [id, key] of CHOICES) {
      // Book settings show the open book's own language; the start screen the language of new books.
      const value = id === "langSet" && book && !book.demo ? bookLanguage(book, pages, S.lang) : S[key];
      $(id).querySelectorAll("button").forEach(b => { const on = b.dataset.v === value; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    }
    showTrial();
    // Screen readers say how the adult entry opens, as long as it needs a hold (#203).
    if (S.gate === "an") $("editBookBtn").setAttribute("aria-describedby", "gateHold"); else $("editBookBtn").removeAttribute("aria-describedby");
    // Checking compares the text with the photo, so the photo is always there (#208).
    $("orig").classList.toggle("hidden", !pages[cur]?.img || (!checking() && (!!book?.demo || S.orig === "aus" || isPageMode(pages[cur]) || readsPicture(pages[cur]) || atEnd)));
    // Photo beside the text on wide screens (CSS); not while comparing, which shows the photo instead of the text.
    $("app").classList.toggle("split", !$("orig").classList.contains("hidden") && !comparing && !checking());
    // Showing or hiding the original page only applies to text view. In book-page view,
    // the page itself is the image; use the eye button to compare it.
    $("origToggle").closest<HTMLElement>(".field")!.hidden = S.view === "side" || !!book?.demo;
    $("linesSet").closest<HTMLElement>(".field")!.hidden = isPageMode(pages[cur]);
    requestAnimationFrame(() => { if ($("reader").classList.contains("pagemode") || $("reader").classList.contains("comparing")) fitPage(); else guide.refresh(); });
    save();
  }
  $("font").onchange = e => { S.font = val(e); applySettings(); };
  for (const k of ["size", "ls", "lh"] as const) $(k).oninput = e => { S[k] = parseFloat(val(e)); applySettings(); };
  for (const [id, key] of CHOICES)
    $(id).onclick = e => { const b = (e.target as HTMLElement).closest("button"); if (b) {
      if (key === "mode") sampleColours = undefined;
      S[key] = b.dataset.v!; if (key === "lines" && S.lines === "kort") S.phrases = "aus";
      // Book settings also set the book's own language: photos added later are read in it (#266).
      const ownLanguage = id === "langSet" && !!book && !book.demo && pages.length > 0;
      if (ownLanguage) book!.lang = S.lang;
      applySettings();
      if (key === "ui") applyTexts();
      if ((key === "practice" || key === "view" || key === "lines" || key === "mode" || key === "sylWords" || key === "guide") && pages[cur]) render();
      if (key === "wordPlayback") stopSpeech();
      if (key === "together") renderTogether();
      if (key === "hyph") { const read = pages.filter(pg => pg.status === "done"); read.forEach(retext); saveChange({ pages: read }); if (pages[cur]) render(); }
      // Only the workshop's choice changes the selected page. On the start screen the choice is for new
      // books: the pages of the book read last are still in memory there, but no book is shown (#241).
      if (key === "lang" && id === "langSet" && pages[cur] && pages[cur].lang !== S.lang) relang(pages[cur]);
      else if (ownLanguage) saveChange({ lang: true });
      if (key === "mode" || key === "lang") morphCheck();
    } };
  function showTrial() { $("trialSet").querySelectorAll("button").forEach(b => b.classList.toggle("on", (b.dataset.v === "an") === trial.on())); }
  $("trialSet").onclick = e => { const b = (e.target as HTMLElement).closest("button"); if (b) { trial.set(b.dataset.v === "an"); showTrial(); } };
  window.addEventListener("storage", e => { trial.changed(e.key); showTrial(); });   // Switched in another tab.
  $<HTMLButtonElement>("compareBtn").onclick = () => { comparing = !comparing; setCompareBtn(); render(); };
  const settingsOpen = () => $("settings").classList.contains("open");
  let settingsAdult = false;
  function showSettings(on: boolean, adult = false) {
    const wasOpen = settingsOpen();
    const returnAdult = settingsAdult;
    settingsAdult = on && adult;
    $("settings").inert = !on;
    $("settings").classList.toggle("adult-setup", settingsAdult);
    $("adultSettings").hidden = $("setupScope").hidden = !settingsAdult;
    $(settingsAdult ? "adultAppearanceQuick" : "quickSettingsHome").append($("quickSettings"));
    $("setTitle").dataset.t = settingsAdult ? "readingSetup" : "adjust";
    $("setTitle").textContent = t($("setTitle").dataset.t!);
    $<HTMLButtonElement>("setBtn").classList.toggle("on", $("settings").classList.toggle("open", on));
    $("setBtn").setAttribute("aria-expanded", String(on));
    document.body.classList.toggle("settings-open", on);   // Wide screens move the page beside the panel.
    if (on) { closeEditEntry(); $("setClose").focus(); }
    else if (wasOpen) {
      $(returnAdult ? (view === "read" ? "editBookBtn" : "bookMenuBtn") : "setBtn").focus();
      if (checking()) { taps.hide(); renderPageTools(); }   // The page is in view again: it must be seen before a tap counts.
    }
  }
  // From 840 px the settings are a panel beside the page (CSS), not a sheet over it.
  const sidePanel = () => matchMedia("(min-width: 840px)").matches;
  $<HTMLButtonElement>("setBtn").onclick = () => showSettings(!settingsOpen());
  $<HTMLButtonElement>("setClose").onclick = () => showSettings(false);
  // A tap outside the settings sheet closes it and does nothing else, so closing does not
  // also read a word aloud or leave the book. The toolbar stays usable. The side panel on
  // wide screens stays open, so a child can tap a word to hear the changed settings.
  let swallowClick = false;
  document.addEventListener("pointerdown", e => {
    swallowClick = false;
    // The second of two quick taps on the last page to check: the bar has other buttons in this place now (#208).
    if (taps.repeats() && Math.hypot(e.clientX - lastCheckTap.x, e.clientY - lastCheckTap.y) < 48) {
      e.preventDefault(); e.stopPropagation(); swallowClick = true;
      return;
    }
    if (!settingsOpen() || sidePanel() || (e.target as Element).closest("#settings, #dock, #setBtn, #focusBtn")) return;
    e.preventDefault(); e.stopPropagation();
    showSettings(false); swallowClick = true;
  }, true);
  document.addEventListener("click", e => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
  for (const [i, id] of ["c0", "c1"].entries())
    $(id).oninput = e => { const c = S.colors.split(","); c[i] = val(e); S.colors = c.join(","); applySettings(); };
  // Reading mode fills the whole screen where the browser can (src/fullscreen.ts).
  const installedApp = () => matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const fullscreen = readingFullscreen({
    enabled: () => !!document.fullscreenEnabled,
    installed: installedApp,
    element: () => document.fullscreenElement,
    request: () => document.documentElement.requestFullscreen(),
    exit: () => document.exitFullscreen(),
  }, () => setReadingMode(false));
  document.addEventListener("fullscreenchange", () => fullscreen.changed());
  /** Reading mode: only the page and the reading controls. */
  function setReadingMode(on: boolean) {
    document.body.classList.toggle("focus", on);
    if (on) { showSettings(false); leaveEditEntry("focusBtn"); fullscreen.enter(); } else fullscreen.leave();
    setFocusBtn();
  }
  $<HTMLButtonElement>("focusBtn").onclick = () => {
    setReadingMode(!document.body.classList.contains("focus"));
    window.scrollTo(0, 0);
  };

  let toastTimer = 0;
  /**
   * A short message at the top. With `action`, it has a button for the action while it shows (Undo). That is the only
   * way to bring a page back, so any other message stands beside it instead of taking its place.
   */
  function toast(msg: string, ms = 2600, action?: { label: string; run: () => void }) {
    const button = $<HTMLButtonElement>("toastAction");
    if (!action && !button.hidden) { notice("toast", msg, { ms }); return; }
    endNotice("toast");
    $("toastMsg").textContent = msg; $("toast").classList.add("show");
    button.hidden = !action; button.textContent = action?.label ?? "";
    button.onclick = action ? () => { hideToast(); action.run(); tellWaiting(); } : null;
    clearTimeout(toastTimer); toastTimer = window.setTimeout(hideToast, ms);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    $("toast").classList.remove("show");
    const button = $<HTMLButtonElement>("toastAction"); button.hidden = true; button.onclick = null;
  }

  /**
   * A message of its own, beside the toast: it takes neither Undo nor another message away, and stays when the adult
   * goes elsewhere. It replaces an earlier one `about` the same thing, as a new element, so that it is read out again.
   */
  function notice(about: string, text: string, { className = "", ms }: { className?: string; ms?: number } = {}) {
    const p = document.createElement("p"); p.textContent = text; p.className = className; p.dataset.about = about;
    endNotice(about); $("notices").append(p);
    if (ms) setTimeout(() => p.remove(), ms);
    return p;
  }
  function endNotice(about: string) { for (const old of $("notices").querySelectorAll("p")) if (old.dataset.about === about) old.remove(); }
  function failureNotice(about: string, text: string) { notice(about, text, { className: "failed", ms: 10_000 }); }
  /** Run `tell` once no dialog is open: screen readers do not read what is outside it. */
  function afterDialogs(tell: () => void) {
    const dialog = document.querySelector("dialog:modal");
    if (dialog) dialog.addEventListener("close", () => afterDialogs(tell), { once: true }); else tell();
  }

  /** The same for what happens while nobody may be looking: it also waits until the tab is on screen. */
  function whenSeen(tell: () => void) {
    if (document.hidden) document.addEventListener("visibilitychange", () => whenSeen(tell), { once: true }); else afterDialogs(tell);
  }

  /** What is to be said about a page once Undo is over; Undo must stay in reach for its whole time. */
  let waitingMessage: (() => void) | null = null;
  function tellAboutPage(pg: Page, key: string) {
    waitingMessage = () => { if (pages.includes(pg)) toast(t(key, { n: pages.indexOf(pg) + 1 }), 6000); };
    if ($("toastAction").hidden) tellWaiting();
  }
  function tellWaiting() { const tell = waitingMessage; waitingMessage = null; tell?.(); }

  // ---------- Screen ----------
  // Keep the screen on while a book is open, so a slow reader's page does not go dark (src/wakelock.ts).
  const wake = screenWakeLock("wakeLock" in navigator ? navigator.wakeLock : undefined, () => document.visibilityState === "visible");
  for (const type of ["pointerdown", "keydown", "wheel"]) document.addEventListener(type, () => wake.activity(), { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => wake.visibilityChanged());

  // ---------- Pages ----------
  const pages: Page[] = [];
  let cur = 0;
  /** The calm end of the book after its last page, while reading (src/pageturn.ts). */
  let atEnd = false;
  const touchPage = (pg: Page) => { pg.changeVersion = (pg.changeVersion || 0) + 1; };

  // ---------- Book storage (IndexedDB, on this device only) ----------
  let storageWarned = false;
  /** What the device said, not only that it stored nothing. */
  const logRefusal = (e: unknown) => console.error(e instanceof Error && e.cause || e);
  const storageFail = (e: unknown) => {
    logRefusal(e);
    // Told once, when it can be seen: several saves may have failed by the time a dialog closes.
    if (!storageWarned) afterDialogs(() => { if (!storageWarned) { storageWarned = true; failureNotice("storage", t("noStorage")); } });
  };

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const ctx2d = (c: HTMLCanvasElement) => c.getContext("2d")!;
  const canvasBlob = (c: HTMLCanvasElement, q = 0.85) => new Promise<Blob | null>(r => c.toBlob(r, "image/jpeg", q));
  /** The address of a picture to show, or null if the browser cannot make it: showing one must not stop the work on its page. */
  function preview(c: HTMLCanvasElement, q = 0.88): string | null {
    try {
      const url = c.toDataURL("image/jpeg", q);
      return url.startsWith("data:image/") ? url : null;   // Without room for the picture some browsers give an empty one.
    } catch (e) { console.error(e); return null; }
  }
  /** Without an address with the picture in it, a page's background is shown from its file. If that fails too, the page shows its plain text. */
  function addressBackground(pg: Page) {
    if (pg.clean || !pg.cleanBlob) return;
    try { pg.clean = URL.createObjectURL(pg.cleanBlob); } catch (e) { console.error(e); }
  }
  const blobToCanvas = (blob: Blob) => new Promise<HTMLCanvasElement>((res, rej) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      try { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; ctx2d(c).drawImage(img, 0, 0); res(c); } catch (e) { rej(e); }
      URL.revokeObjectURL(url);
    };
    img.onerror = e => { URL.revokeObjectURL(url); rej(e); }; img.src = url;
  });

  // The loaded copies of books in this tab, and what each still has to store (src/sessions.ts).
  const sessions = createSessions({
    store: bookStorage, uid, now: Date.now,
    encode: (picture, field) => canvasBlob(picture as HTMLCanvasElement, field === "photoBlob" ? 0.8 : undefined),
    failed: storageFail,
    newer: (bookId, row) => { const pg = pageOf(bookId, row.id); if (pg) showNewer(pg, row); },
    notReady: tellPhoto,
    // Show what is not saved where an adult can act on it: the open book's page list and the shelf.
    changed: bookId => {
      renderPhotoNotice();
      if (session?.bookId === bookId) { if (unsavedPages() === unsavedShown) renderUnchecked(); else renderThumbs(); }
      if (!$("start").hidden) renderShelf();
    },
    notTold: e => console.error(e),
  });
  // What is unsaved, typed or still on its way lives only in this tab: ask before it is reloaded or closed.
  window.addEventListener("beforeunload", e => { if (sessions.atRisk()) e.preventDefault(); });
  /** Sessions that have ended: their book was changed or deleted. Nothing of them is stored or recognised any more. */
  const over = new WeakSet<Session>();
  /** Pages deleted for good. */
  const removed = new WeakSet<Page>();
  const isRemoved = (pg: Page) => removed.has(pg) || (!!pg.owner && over.has(pg.owner));
  const isUnsaved = (pg: Page) => !!pg.id && !!pg.owner?.isUnsaved(pg.id);
  /** The page on screen, or kept for Undo, that has this ID now: its book may have been opened again since it was asked for. */
  const pageOf = (bookId: string, id: string) => [...pages, ...(undoable ? [undoable.pg] : [])].find(pg => pg.id === id && pg.owner?.bookId === bookId);

  /** The open book's session; null for the sample, which is never stored. */
  let session: Session | null = null;
  let book: Book | null = null;
  // Links and Back steps, and which navigation is the latest (src/navigation.ts).
  const nav = createNavigation({
    get hash() { return location.hash; },
    get state() { return history.state; },
    pushState: (state, unused, url) => history.pushState(state, unused, url),
    replaceState: (state, unused, url) => history.replaceState(state, unused, url),
    go: delta => history.go(delta),
  });
  function releaseImage(src: string | null | undefined) {
    if (src?.startsWith("blob:")) URL.revokeObjectURL(src);
  }
  function releasePageImages(pg: Page) { releaseImage(pg.img); releaseImage(pg.clean); }
  /** Pages waiting for or in recognition. They outlive leaving their book, and reopening it reuses them. */
  function recognitionPages(): Page[] { return recognition.pages(); }
  /** Put the open book away. What is still to be stored of it is with its session. */
  function closeBook() {
    clearTimeout(titleTimer); titleTimer = 0;
    closeEditEntry(); showScreen({ kind: "overview" }); hideUndo(); waitingMessage = null;
    // Pages still to be recognised keep their images; the scheduler lets them go when they are done.
    const recognising = new Set(recognitionPages());
    pages.forEach(pg => { if (!recognising.has(pg)) releasePageImages(pg); });
    pages.length = 0; cur = 0; book = null; session = null;
  }
  function newBook(demo = false) {
    const fromSample = !demo && !!book?.demo && !$("app").hidden;
    sendTitle(); closeBook();
    book = { id: demo ? "sample" : uid(), title: "", created: Date.now(), demo };
    if (!demo) session = sessions.create(book.id);
    // A book started from the open sample takes the sample's place: Back and "Read book" lead to it, not into the sample.
    if (fromSample) writeLocation({ view: "read", bookId: book.id }, false);
  }

  let persistAsked = false;
  const pageIds = () => pages.map(p => p.id).filter((id): id is string => !!id);
  /** Set while a title just entered is not on its way to the device yet. */
  let titleTimer = 0;
  function sendTitle() {
    if (!titleTimer) return;
    clearTimeout(titleTimer); titleTimer = 0;
    saveChange({ title: true });
  }
  /** Ask the browser to keep books when storage is low. */
  function askToKeep() {
    if (!persistAsked && navigator.storage?.persist) { persistAsked = true; navigator.storage.persist().catch(() => {}); }
  }

  /** What an adult has changed in the open book. */
  interface Change {
    /** Pages with new content, among them new pages. */
    pages?: readonly Page[];
    /** Pages were added, moved, deleted or brought back. */
    list?: boolean;
    /** A page was deleted or brought back: from one deletion mark to another, or none. */
    mark?: { pg: Page; from: DeletedMark | null; to: DeletedMark | null };
    title?: boolean;
    /** The book's language, chosen together with the page if there is one. */
    lang?: boolean;
    /** The first page may have a new picture. */
    picture?: boolean;
    /** The typed text the change consists of. */
    typed?: Input;
  }
  /** Save a change to the open book as one: every change an adult makes goes through here. The sample is never stored. */
  async function saveChange({ pages: changed = [], list, mark, title, lang, picture, typed }: Change) {
    if (!session || !book) return;
    const fresh = session.revision === undefined, details = new Map<string, Detail>(), entered = session.drafts.latest("title");
    if (title || fresh) details.set("title", { value: book.title, ...(entered ? { inputs: [entered] } : {}) });
    if (fresh) details.set("created", { value: book.created });
    if (lang) details.set("lang", { value: book.lang, page: changed[0]?.id });
    const first = pages[0], cover = (list || picture) && first?.canvas ? thumbnail(first.canvas) : null;
    // Without a picture of a new photo the shelf shows none. The earlier one stays only while the photo is the same.
    const outdatedCover = !cover && picture && !!first && changed.includes(first);
    await answerOf(session, session.save(action({
      details, ...(list ? { list: pageIds() } : {}), covers: new Map(cover || outdatedCover ? [[first.id!, cover]] : []),
      pages: new Map(changed.map(pg => [pg.id!, pageChange(pg, typed && [typed])])),
      marks: new Map(mark ? [[mark.pg.id!, { from: mark.from, to: mark.to }]] : []),
    })));
  }
  /** A book's cover on the shelf, or null if it cannot be made: that must not keep the change it goes with from being stored. */
  function thumbnail(picture: HTMLCanvasElement): string | null {
    try {
      const c = document.createElement("canvas"), k = 240 / Math.max(picture.width, picture.height);
      c.width = Math.round(picture.width * k); c.height = Math.round(picture.height * k);
      ctx2d(c).drawImage(picture, 0, 0, c.width, c.height);
      return preview(c, 0.8);
    } catch (e) { console.error(e); return null; }
  }
  /** Save what recognition made of a page, also after its book was left. */
  function saveResult(pg: Page) {
    if (pg.owner) answerOf(pg.owner, pg.owner.save(action({ pages: new Map([[pg.id!, pageResult(pg)]]) })));
  }
  /** Wait for what a session answers. If another tab was first, its book is put away, whoever asked. */
  async function answerOf<A>(asked: Session, answer: Promise<A>): Promise<A> {
    const a = await answer;
    if (a === "refused") stopped(asked); else askToKeep();
    if (a === "saved") pages.forEach(pictureFromFile);   // The file of a photo that could not be shown may be there now.
    return a;
  }
  /** Pictures the adult has been told about. Trying again by hand asks about them anew. */
  let toldPhotos = new WeakSet<object>();
  /** Say why a page of the open book is not saved, if its photo is why. A child who reads is not told. */
  function tellPhoto(bookId: string, ids: readonly string[]) {
    const picture = (pg: Page) => pg.canvas ?? pg.photo ?? pg;
    afterDialogs(() => {
      if (session?.bookId !== bookId || view !== "workshop" || $("app").hidden) return;
      const i = pages.findIndex(pg => ids.includes(pg.id!) && isUnsaved(pg) && !toldPhotos.has(picture(pg)));
      if (i < 0) return;
      toldPhotos.add(picture(pages[i])); photoTold = pages[i];
      failureNotice("photo", t("photoNotReady", { n: i + 1 }));
    });
  }
  /** The page that message is about. It keeps its page's number, and goes with the page or once that is saved. */
  let photoTold: Page | null = null;
  function renderPhotoNotice() {
    if (!photoTold) return;
    const i = pages.indexOf(photoTold), shown = $("notices").querySelector('p[data-about="photo"]');
    if (i < 0 || !isUnsaved(photoTold)) { photoTold = null; endNotice("photo"); return; }
    const text = t("photoNotReady", { n: i + 1 });
    if (shown && shown.textContent !== text) shown.textContent = text;
  }
  function saveAgainByHand() { toldPhotos = new WeakSet(); saveAgain(); }
  /** Try again to save what waits. */
  function saveAgain() { sendTitle(); if (session) answerOf(session, session.retry()); }

  /** The adult has turned to this page: the book opens there next. What could not be saved is tried again. */
  function savePlace() {
    const id = pages[cur]?.id;
    if (!session || !id) return;
    session.choose(id);
    if (session.isUnsaved()) saveAgain();
  }
  /** The book is left: what could not be saved is tried again. Where it opens next was decided when a page was last turned to. */
  function saveLeaving() { sendTitle(); if (session?.waits()) saveAgain(); }

  /** Save that an adult has checked a page (#208). It counts, and the page list shows it, once it is stored. */
  async function saveCheck(pg: Page) {
    const { owner } = pg, id = pg.id!, seen = { ...pg, paras: structuredClone(pg.paras) };
    const now = () => (owner ? pageOf(owner.bookId, id) : pg), same = () => { const shown = now(); return !shown || sameText(seen, shown); };
    const answer = owner ? await answerOf(owner, owner.commit(id, { ...pageChange(pg), check: true }, same)) : "saved";   // The sample is never stored.
    const shown = now();
    if (!shown) return;
    if (answer === "unsaved") tellAboutPage(shown, "checkNotSaved");
    // A correction made since keeps the check, here as on the device.
    if (answer !== "saved" || shown.recognition !== seen.recognition) return;
    shown.checked = true;
    renderThumbStatus(shown);
    // A message on screen is worth more than this one: Undo after deleting a page, or a check that failed.
    if (view === "workshop" && workshopScreen.kind === "overview" && pages.includes(shown) && allChecked(pages) && !$("toast").classList.contains("show")) toast(t("allChecked"));
  }
  /** Show what another tab has made of the page in the recognition both have asked for. */
  function showNewer(pg: Page, row: Row) {
    releasePageImages(pg);
    Object.assign(pg, shownPage(row, pg.owner), { deleted: pg.deleted });
    touchPage(pg);
    if (pages[cur] === pg) render(); else renderThumbs();
  }

  /** Show a page's new picture; if that cannot be made, none until its file is there. */
  function showPicture(pg: Page) { pg.img = pg.canvas ? preview(pg.canvas) : null; pictureFromFile(pg); }
  /**
   * A page without a picture to show gets it from the file of its photo, unless it has another photo or is gone by then.
   * Only the photo is drawn: a full drawing would close a tool the adult is using. If it cannot be shown, it stays away.
   */
  async function pictureFromFile(pg: Page) {
    const source = pg.canvas;
    if (pg.img || !source) return;
    const file = pg.inputBlob ?? await sessions.file(source, "inputBlob");
    const kept = pages.includes(pg) || pg === undoable?.pg || recognitionPages().includes(pg);
    if (!file || pg.canvas !== source || pg.img || !kept) return;
    try {
      pg.img = URL.createObjectURL(file);
      if (pages[cur] === pg) {
        renderPhoto(pg);
        if (!atEnd && readsPicture(pg)) renderPicture(pg);
        applySettings();
      }
      renderThumbs();
    } catch (e) { console.error(e); }
  }

  function shownPage(row: Row, owner: Session | undefined): Page {
    const pg: Page = { ...pageFrom(row), owner, progress: 0, img: null, clean: null }, { canvas, inputBlob, cleanBlob } = pg;
    try {
      pg.img = inputBlob ? URL.createObjectURL(inputBlob) : canvas ? preview(canvas) : null;
      pg.clean = cleanBlob ? URL.createObjectURL(cleanBlob) : null;
      return pg;
    } catch (e) { releasePageImages(pg); throw e; }
  }

  /**
   * Load a book and show it, unless a newer navigation came first (`route.ticket`). `newest`: in place of the
   * notice that it was changed in another tab, which stays until then. Answers false if it could not be shown.
   */
  async function openBook(route: Extract<Route, { to: "load" }>, newest = false): Promise<boolean> {
    const notLoaded = (e: unknown) => {
      console.error(e);
      if (!newest && nav.isCurrent(route.ticket)) { showShelf(); failureNotice(route.bookId, t("bookNotLoaded")); }
      return false;
    };
    let opened: Opened;
    try { opened = await sessions.open(route.bookId, { load: newest, current: () => nav.isCurrent(route.ticket) }); } catch (e) { return notLoaded(e); }
    if (!nav.isCurrent(route.ticket) || opened.state === "overtaken") return true;
    sendTitle();   // The book on screen could be given a title until now.
    if (opened.state === "missing") {
      if (newest) showOutdated({ bookId: route.bookId, reason: "deleted", texts: [], work: false }, route); else showShelf();
      return true;
    }
    if (opened.state === "refused") { showOutdated(opened.refusal, route); return true; }
    const { session: owner, view: { book: stored, rows, list } } = opened, refusal = sessions.refusal(owner.bookId);
    // Deleted pages wait out their undo time (src/page-undo.ts): only the latest open deletion can be
    // undone, and every other one is final now.
    const deletions = pendingDeletions([...rows.values()], Date.now()), open = deletions.undo;
    // Undo, also after a reload, for the rest of the time. An offer for another deletion of this book ends.
    const kept = undoable && open && undoable.pg.owner === owner && undoable.pg.id === open.id && same(undoable.pg.deleted, open.deleted) ? undoable.pg : null;
    // A page still waiting for or in recognition from an earlier visit stays the same object: it is recognised once.
    const recognising = new Map(recognitionPages().filter(pg => pg.owner === owner).map(pg => [pg.id, pg]));
    // Everything that is to be shown is made before anything on screen goes: it can fail for want of memory.
    const made: Page[] = [], shown = (row: Row) => { const pg = shownPage(row, owner); made.push(pg); return pg; };
    let loaded: Page[], offered: Page | null;
    try {
      loaded = list.map(id => {
        const row = rows.get(id)!, pg = recognising.get(id);
        return pg && row.status !== "done" && row.recognition === pg.recognition ? pg : shown(row);
      });
      offered = open && (kept ?? shown(open));
    } catch (e) { made.forEach(releasePageImages); return notLoaded(e); }
    try {
      closeBook();
      session = owner;
      book = { ...stored, title: (stored.title ?? "") as string } as Book;
      pages.push(...loaded);
      cur = resumePage(stored.lastPage, pages.length);
      if (route.pageId) { const i = pages.findIndex(pg => pg.id === route.pageId); if (i >= 0) cur = i; }
      showView(route.view); render();
    } catch (e) {
      if (refusal) {
        made.forEach(releasePageImages);
        showOutdated(refusal, route);
        return notLoaded(e);
      }
      console.error(e);   // The book is open. What is to be done with it now does not depend on how much of it could be drawn.
    }
    made.forEach(pictureFromFile);
    if (refusal) sessions.dismiss(refusal);
    for (const row of deletions.final) answerOf(owner, owner.end(row.id, row.deleted!));
    const waiting = pages.filter(p => p.status === "wait"), left = waiting.filter(p => made.includes(p));
    for (const p of left) p.leftOver = p.recognition ?? "";
    if (left.length && trial.on()) whenSeen(() => { notice("trial", t("trialLeftOver"), { ms: 10_000 }); });
    waiting.forEach(p => recognition.enqueue(p));
    recognition.run();
    if (undoable?.pg.owner?.bookId === owner.bookId && !kept) finishDeletion();
    if (offered) offerUndo(offered);
    return true;
  }

  // ---------- A book that another tab has changed or deleted (#285) ----------
  const outdated = new OutdatedView(t, {
    load: bookId => openBook({ to: "load", bookId, view, ...(outdatedPage ? { pageId: outdatedPage } : {}), ticket: nav.begin() }, true),
    // Without a text to copy there is nothing to come back for.
    leave: refusal => { if (!refusedTexts(refusal).length) sessions.dismiss(refusal); goHome(); },
  });
  /** The page that was open when the notice took the book's place. */
  let outdatedPage: string | undefined;
  /** A session has ended because another tab was first. If its book is on screen, the notice takes its place. */
  function stopped(ended: Session, refusal = sessions.refusal(ended.bookId)) {
    if (!over.has(ended)) {
      over.add(ended);
      if (undoable?.pg.owner === ended) finishDeletion();
    }
    if (session !== ended || !refusal) return;   // Without a refusal, the book was deleted here.
    if ($("app").hidden) closeBook(); else showOutdated(refusal, { view, pageId: pages[cur]?.id });
  }
  function showOutdated(refusal: Refusal, at: { view: "read" | "workshop"; pageId?: string }) {
    photoRequest = null; photoBatches.cancel();   // A photo not accepted yet comes too late, as after leaving the book.
    leaveView(); bookRecognition.stop(); closeBook();
    view = at.view; outdatedPage = at.pageId;
    $("start").hidden = true;
    outdated.show(refusal);
    window.scrollTo(0, 0);
  }

  /** Counts how often the adult has come back to the tab. */
  let returns = 0;
  /**
   * Ask whether the open book is still the newest version, before the adult does work that could not be stored. Answers
   * whether to go on: in the same open book, and only while it is still `wanted`. If the book is not the newest version,
   * the notice takes its place, but not when that is not wanted any more: whoever has gone on is not interrupted.
   * An answer from before the adult last came back does not count: the book may have been changed since, so it is asked
   * once more. If the device refuses to answer they go on: storing compares again. If it never answers, nothing follows.
   */
  async function askVersion(asked: Session, wanted: () => boolean): Promise<boolean> {
    const valid = () => session === asked && !isDeleting(asked.bookId) && wanted();
    let since: number;
    do {
      since = returns;
      const refusal = await asked.overtaken(valid).catch(e => { console.error(e); return undefined; });
      if (refusal) stopped(asked, refusal);
    } while (valid() && since !== returns);
    return valid();
  }
  /** Counts what the adult has asked to open. */
  let requests = 0;
  /**
   * What the adult asks for now, a tool or photos, may still open while the returned function says so: until they ask for
   * something else, go elsewhere or, if it is about the selected page, select another one. Nor does it open over a dialog
   * that was opened since and still is; one closed again does not matter. `within`: it is about this open dialog, until that is closed.
   */
  function newRequest(aboutPage = true, within?: HTMLDialogElement): () => boolean {
    const mine = ++requests, ticket = nav.current(), page = pages[cur], open = document.querySelector("dialog:modal");
    const free = () => { const now = document.querySelector("dialog:modal"); return !now || now === open; };
    return () => mine === requests && nav.isCurrent(ticket) && (!aboutPage || pages[cur] === page) && (within ? within.open : free());
  }
  /** Open something after asking, if the adult still wants it then. */
  async function whenCurrent(action: () => void, aboutPage = true) {
    const wanted = newRequest(aboutPage);
    if (!session || await askVersion(session, wanted)) action();
  }
  // An adult who comes back to the workshop hears of it at once, but never while a photo is on its way or something is open.
  const returnCheck = createReturnCheck({
    watching: () => !!session && view === "workshop" && !$("app").hidden,
    occupied: () => !!photoRequest || photoBatches.running || bookRecognition.running || !!document.querySelector("dialog[open]"),
    ask: async wanted => { if (session) await askVersion(session, wanted); },
  });
  const comeBack = () => { if (!document.hidden) { returns++; returnCheck.back(); checkPhotoDialog(); } };
  document.addEventListener("visibilitychange", comeBack);
  for (const event of ["focus", "pageshow"]) window.addEventListener(event, comeBack);
  document.addEventListener("close", () => { returnCheck.free(); }, true);

  /** The start screen with books or without: the sample and the book language each move to their other place (#211). */
  function arrangeStart(filled: boolean) {
    const sample = $("demoBtn");
    $("shelf").hidden = !filled;
    $("start").classList.toggle("has-books", filled);
    sample.className = filled ? "linkbtn" : "cta";
    if (filled) $("startMoreTitle").after(sample); else $("startActions").prepend(sample);
    $(filled ? "newBookLanguage" : "startLanguage").append($("langStart"));
    if (filled) return;
    $<HTMLDialogElement>("newBookDialog").close();   // The last book was deleted in another tab.
    $("start").classList.remove("show-intro"); $("startHelpBtn").setAttribute("aria-expanded", "false");
  }
  let shelfDrawn = 0;
  async function renderShelf() {
    const drawing = ++shelfDrawn;
    let stored: Book[] = [];
    try { stored = await allBooks<Book>(); } catch { /* No storage available: show only books in memory. */ }
    // Books are shown as this tab will leave them, also when storage has none of them yet.
    const shown = await sessions.shelf(stored);
    if (drawing !== shelfDrawn) return;   // It is being drawn again with newer books.
    const books = shown.map(b => b.book as Book), unsavedIds = shown.filter(b => b.state).map(b => b.book.id);
    books.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    if ($("shelf").hidden !== !books.length) arrangeStart(books.length > 0);
    // Every save draws the covers again: the one with the focus keeps it.
    const focused = document.activeElement?.closest<HTMLElement>(".book")?.dataset.id;
    for (const old of $("books").querySelectorAll(".book")) old.remove();
    for (const b of books) {
      const el = document.createElement("button");
      el.className = "book"; el.dataset.id = b.id;
      const n = (b.pageIds || []).length, position = bookPosition(b.lastPage, n);
      // Children see the cover, the bar and the title; the pages in words are for screen readers (#211).
      el.innerHTML = `<span class="cover"></span><b></b> <span class="sr-only">${n === 1 ? t("page1") : t("pagesN", { n })}</span> <span class="sr-only resume">${n ? t("continuePage", { a: resumePage(b.lastPage, n) + 1, b: n }) : ""}</span>`;
      if (unsavedIds.includes(b.id)) el.insertAdjacentHTML("beforeend", ` <span class="unsaved">${t("notSaved")}</span>`);
      const cover = el.querySelector<HTMLElement>(".cover")!;
      if (b.cover) cover.style.backgroundImage = `url(${b.cover})`;
      if (position !== null) cover.innerHTML = `<span class="progress" aria-hidden="true"><span style="width: ${position * 100}%;"></span></span>`;
      el.querySelector("b")!.textContent = b.title || t("untitled");
      el.onclick = () => show(nav.go({ to: "book", bookId: b.id }));
      $("newBookBtn").before(el);
      if (b.id === focused) el.focus({ preventScroll: true });
    }
  }

  // ---------- Deleting a page, with Undo (#205, src/page-undo.ts) ----------
  /** The latest deleted page, while it can still be brought back. */
  let undoable: { pg: Page; timer: number } | null = null;

  async function deletePage(i: number) {
    const pg = pages[i];
    // The only page goes only with its book: "Delete book", which asks to tap again.
    if (!pg || !book || pages.length < 2) return;
    finishDeletion();   // Only the latest deletion can be undone.
    const mark = pg.deleted = deletionMark(pages.map(p => p.id), i, Date.now());
    pages.splice(i, 1);
    recognition.discard(pg);
    cur = Math.min(cur, pages.length - 1);
    offerUndo(pg);
    // The book without the page and the page with its undo mark are saved together, so a reload can still undo.
    // Asked for before drawing, which may fail.
    const saving = saveChange({ list: true, mark: { pg, from: null, to: mark } });
    if (guideOf(workshopScreen)) goOn(i - 1);   // The page after it has taken its place.
    savePlace();
    render();
    if (finishing()) focusScreen();
    await saving;
  }
  /** Offer Undo for a deleted page for the rest of its undo time; then the deletion is final. */
  function offerUndo(pg: Page) {
    if (undoable?.pg !== pg) finishDeletion();
    else clearTimeout(undoable.timer);
    const left = undoLeft(pg.deleted, Date.now());
    undoable = { pg, timer: window.setTimeout(() => { finishDeletion(); tellWaiting(); }, left) };
    toast(t("pageDeleted"), left, { label: t("undo"), run: undoDelete });
  }
  /** Bring the deleted page back where it was, with everything it had. */
  function undoDelete() {
    const u = undoable, mark = u?.pg.deleted;
    if (!u || u.pg.owner !== session || !mark) return;
    if (!undoLeft(mark, Date.now())) { finishDeletion(); return; }   // The timer is late.
    clearTimeout(u.timer); undoable = null;
    const pg = u.pg, at = restoreIndex(pages.map(p => p.id), mark);
    pg.deleted = undefined;
    pages.splice(at, 0, pg);
    cur = at;
    if (pg.status === "wait") recognition.enqueue(pg);
    saveChange({ list: true, mark: { pg, from: mark, to: null } }); savePlace(); recognition.run(); render();
  }
  /** The undo time is over, or another page was deleted: the page goes for good. */
  function finishDeletion() {
    const u = undoable;
    if (!u) return;
    clearTimeout(u.timer); undoable = null; hideUndo();
    if (!pages.includes(u.pg) && !recognitionPages().includes(u.pg)) releasePageImages(u.pg);
    removed.add(u.pg);
    const { owner, id, deleted } = u.pg;
    if (owner && id && deleted) answerOf(owner, owner.end(id, deleted));
  }
  /** Take the Undo button away (leaving the book); the deletion stays open until its time ends. */
  function hideUndo() { if (!$("toastAction").hidden) hideToast(); }
  function movePage(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= pages.length) return;
    const selected = pages[cur];
    [pages[i], pages[j]] = [pages[j], pages[i]];
    cur = selectedIndex(pages, selected, cur);
    saveChange({ list: true }); render();
  }
  /** Books being deleted, by ID. Until the device has answered, such a book can still come back whole. */
  const deleting = new Set<string>();
  /** Asked before anything that began earlier changes a book: a picture that loads, a hand that lets go. */
  const isDeleting = (bookId: string | null | undefined) => !!bookId && deleting.has(bookId);
  /** A book being deleted takes no changes: they would be lost with it. Reading it and leaving it stay possible. */
  function guardDeleting() {
    const on = isDeleting(book?.id);
    for (const el of document.querySelectorAll<HTMLElement>(".title-edit, .book-menu, #finish, #checkNotice, #thumbs, .page-toolbar, #edit, #checkActions, #together, #toastAction")) el.inert = on;
    $("reader").inert = on && view === "workshop";   // Its text boxes can be moved there.
  }
  async function deleteBook() {
    if (!book) return;
    const gone = book, owner = session, all = [...pages];
    if (owner) {
      deleting.add(gone.id); guardDeleting();
      photoRequest = null; photoBatches.cancel();   // A photo not accepted yet comes too late, as after leaving the book.
      const title = gone.title || t("untitled"), exit = $("readBookBtn");
      const progress = notice(gone.id, t("deletingBook", { title }));
      exit.focus({ preventScroll: true });   // The menu it was in takes no input now.
      const answer = await owner.remove().catch(e => { logRefusal(e); return "failed" as const; });
      deleting.delete(gone.id); guardDeleting(); progress.remove();
      if (answer === "changed") { stopped(owner); return; }   // It is another book now than the one to be deleted.
      if (answer === "failed") {
        // Told every time, wherever the adult is now: the book they wanted gone is still on the device.
        afterDialogs(() => failureNotice(gone.id, t("bookNotDeleted", { title })));
        if (book?.id === gone.id && document.activeElement === exit) $("bookMenuBtn").focus({ preventScroll: true });
        return;
      }
      over.add(owner);
      practice.forget("book", gone.id);
      if (undoable?.pg.owner === owner) finishDeletion();
    }
    all.forEach(releasePageImages);
    // The adult may have gone to the shelf or into another book meanwhile, and stays there.
    if (book?.id === gone.id) {
      closeBook();
      if (!$("app").hidden) goHome();
    }
    if (!$("start").hidden) renderShelf();
  }

  const titleFields = [$<HTMLInputElement>("bookTitle"), $<HTMLInputElement>("finishTitle")];
  for (const field of titleFields) field.oninput = () => {
    if (!book) return;
    book.title = field.value.trim();
    if (!session || !pages.length) return;   // The sample is never stored; a new book is, with its first page.
    session.drafts.type("title", book.title);
    clearTimeout(titleTimer); titleTimer = window.setTimeout(sendTitle, 400);
  };
  /** The book whose title the fields show. */
  let titled: string | undefined;
  /** Show the open book's title. A field in use keeps exactly what is typed in it, but never into another book. */
  function renderTitle() {
    const own = titled === book?.id;
    titled = book?.id;
    for (const field of titleFields) {
      if (!own) field.value = " ";   // Only another value makes the browser forget what Undo would bring back: the title of the book before.
      if (!own || document.activeElement !== field) field.value = book?.title || "";
    }
  }
  // Reading has one quiet entry into the adult workshop.
  // Design inference from distracting storybook extras, not a tested benefit of this navigation:
  // Takacs, Swart & Bus (2015), doi:10.3102/0034654314566989; Bus et al. (2026),
  // doi:10.1080/10409289.2025.2571978.
  // Check text is the selected page's main action (#207); the secondary tools share its Page menu.
  /** Which pages a guided check leads through: the whole book, or only newly added pages. */
  type Guide = "book" | ReadonlySet<Page>;
  /** The check view (#208): the workshop shows the selected page's photo with its text, instead of the typeset page. */
  type WorkshopScreen =
    | { kind: "overview" }
    /** `guide`: led through what is not checked yet (#209); null: page by page, as with "Check text". */
    | { kind: "check"; guide: Guide | null }
    /** The end of a guided check: the book's title and the way into reading. */
    | { kind: "finish" };
  /** What the workshop shows. */
  let workshopScreen: WorkshopScreen = { kind: "overview" };
  const checking = () => workshopScreen.kind === "check";
  const guideOf = (screen: WorkshopScreen) => (screen.kind === "check" ? screen.guide : null);
  const finishing = () => workshopScreen.kind === "finish";
  /** Change the workshop's screen. The caller draws the page: a book may be changing meanwhile. */
  function showScreen(next: WorkshopScreen) {
    workshopScreen = next;
    document.body.classList.toggle("checking", checking());
    document.body.classList.toggle("finishing", finishing());
    $("finish").hidden = !finishing();
    setMoving(false);
    if (finishing()) { showSettings(false); $<HTMLButtonElement>("finishRead").disabled = false; }
    if (checking()) { comparing = false; setCompareBtn(); }
  }
  // The focus stays on the button: in the text field, the on-screen keyboard would cover the photo.
  $("checkTextBtn").onclick = () => { showScreen(checking() ? { kind: "overview" } : { kind: "check", guide: null }); render(); window.scrollTo(0, 0); };
  /** The page whose new text is being stored right now: the text on screen is out of date (see reprocessBook). */
  let replacing: Page | null = null;
  const taps = createTapGuard<Page>(() => performance.now());
  /** The check view's actions in the bottom bar: a recognised page is confirmed, any other one skipped. */
  function renderCheckActions(pg: Page | undefined, canCrop: boolean) {
    const group = $("checkActions"), confirm = pg?.status === "done";
    const focused = group.contains(document.activeElement) && document.activeElement !== $("checkCrop");
    group.hidden = !checking() || !pg;
    $<HTMLButtonElement>("checkCrop").disabled = !canCrop;
    $("checkNext").hidden = !confirm; $("checkSkip").hidden = confirm;
    if (focused) $(confirm ? "checkNext" : "checkSkip").focus();   // One takes the other's place.
    if (checking() && pg) taps.show(pg, pg.changeVersion || 0, confirm ? "confirm" : "skip"); else taps.hide();
  }
  /** Go on checking after page `from`. After the last one comes the overview, or the finish step for an adult who is led. */
  function goOn(from: number) {
    const guide = guideOf(workshopScreen);
    const next = guide ? nextUnchecked(pages, from, guide === "book" ? undefined : guide) : nextToCheck(pages, from);
    if (next === null) showScreen({ kind: guide ? "finish" : "overview" }); else cur = next;
  }
  /** Confirm or skip the page being checked, and go on. */
  function passPage(confirm: boolean) {
    // The settings sheet covers the photo and the text: uncover them first, and check nothing.
    if (settingsOpen() && !sidePanel()) { showSettings(false); return; }
    const pg = pages[cur];
    if (!checking() || !pg || pg === replacing || !taps.accepts(pg, pg.changeVersion || 0, confirm ? "confirm" : "skip")) return;
    // Not a manual edit: the text is as it was recognised, and recognising the whole book may improve it.
    // A job that is already running must not replace the text the adult has just checked, though.
    if (confirm) {
      if (!confirmable(pg)) { render(); return; }
      touchPage(pg);
    }
    goOn(cur);
    if (confirm) saveCheck(pg);
    savePlace();
    render(); window.scrollTo(0, 0);
    if (!checking()) focusScreen();
  }
  /** The keyboard goes on at the top of the screen; the page's step can be far down a long list. */
  function focusScreen() {
    // Not in the title field: the on-screen keyboard would cover the rest of the step.
    if (finishing()) { $("finishHeading").focus({ preventScroll: true }); return; }
    const toggle = $<HTMLButtonElement>("checkTextBtn");
    (toggle.disabled ? pageMenuButton : toggle).focus({ preventScroll: true });
  }
  /** Say how many pages of the book are not checked yet, and offer to go on with them (#209). */
  function renderUnchecked() {
    const n = book && !book.demo ? uncheckedCount(pages) : 0, saving = session?.saving();
    // How many are left is known once every check is stored. At the end, everything else on its way counts too.
    const tell = saving === "check" || (finishing() && !!saving);
    $("checkNotice").hidden = checking() || (!n && !tell);
    const text = tell ? t("saving") : n === 1 ? t("unchecked1") : t("uncheckedN", { n });
    if ($("checkCount").textContent !== text) $("checkCount").textContent = text;   // Announced only when it changes.
    $("continueChecking").hidden = saving === "check" || !n;
    const waits = !!session?.isUnsaved();
    $("finishUnsaved").hidden = !waits;
    // A title, the order or a deletion that waits is on no page that could say so.
    $("bookUnsaved").hidden = !waits || finishing() || pages.some(isUnsaved);
  }
  $("continueChecking").onclick = () => {
    const first = nextUnchecked(pages, -1);
    if (first === null) return;
    cur = first;
    showScreen({ kind: "check", guide: "book" });
    render(); savePlace(); window.scrollTo(0, 0);
    focusScreen();
  };
  // ---------- The finish step (#209) ----------
  $("finishRead").onclick = () => {
    if (!book) return;
    $<HTMLButtonElement>("finishRead").disabled = true;   // A second tap would go back one step too many.
    cur = 0; savePlace();
    saveLeaving();
    show(nav.go({ to: "reading", bookId: book.id, pageId: pages[0]?.id }));
  };
  // Enter ends the title and goes to the main button; it does not leave the step.
  $("finishTitle").onkeydown = e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); $("finishRead").focus(); } };
  $("finishAdd").onclick = () => addPagesAtEnd();
  $("finishBack").onclick = () => { showScreen({ kind: "overview" }); render(); window.scrollTo(0, 0); focusScreen(); };
  $("finishSaveAgain").onclick = $("bookSaveAgain").onclick = saveAgainByHand;
  $("checkNext").onclick = () => passPage(true);
  $("checkSkip").onclick = () => passPage(false);
  /** Where the check view's buttons were last tapped, in screen pixels. */
  let lastCheckTap = { x: 0, y: 0 };
  $("checkActions").addEventListener("pointerdown", e => { taps.press(); lastCheckTap = { x: e.clientX, y: e.clientY }; });
  $("checkActions").addEventListener("keydown", e => { if (!e.repeat && (e.key === "Enter" || e.key === " ")) taps.press(); });
  $("checkActions").addEventListener("click", () => taps.release());   // "Crop again" uses its press up as well.
  // A finger lifted elsewhere, or that began to scroll, has given its tap up.
  document.addEventListener("pointerup", e => { if (!$("checkActions").contains(document.elementFromPoint(e.clientX, e.clientY))) taps.release(); });
  document.addEventListener("pointercancel", () => taps.release());
  // A held Enter key repeats its click: only the first one counts, also on the button the focus moves to at the end.
  for (const id of ["checkActions", "checkTextBtn", "pageMenuBtn", "finishRead"]) $(id).addEventListener("keydown", e => { if (e.repeat && e.key === "Enter") e.preventDefault(); });
  const pageMenuButton = $<HTMLButtonElement>("pageMenuBtn");
  const fitPageMenu = () => $("pageMenu").style.setProperty("--page-menu-height", Math.max(48, window.innerHeight - pageMenuButton.getBoundingClientRect().bottom - 20) + "px");
  pageMenuButton.addEventListener("click", fitPageMenu, true);
  pageMenuButton.addEventListener("keydown", fitPageMenu, true);
  const pageMenu = new MenuButton(pageMenuButton, $("pageMenu"));
  $("pageEarlierBtn").onclick = () => movePage(cur, -1);
  $("pageLaterBtn").onclick = () => movePage(cur, 1);
  $("deletePageBtn").onclick = () => deletePage(cur);
  function renderPageTools() {
    const pg = pages[cur];
    const actions = pageActions(pg, { index: cur, count: pages.length, editable: !!book && !book.demo, pageView: !!pg && isPageMode(pg) && !comparing });
    for (const [id, enabled] of Object.entries({
      recropBtn: actions.crop, reocrBtn: actions.recognise, ocrRegionsBtn: actions.regions, moveBtn: actions.move,
      resetPlaceBtn: actions.reset, phraseEdit: actions.phrases, checkTextBtn: actions.check,
      replacePhotoBtn: actions.photos, insertBeforeBtn: actions.photos, insertAfterBtn: actions.photos,
      pageEarlierBtn: actions.earlier, pageLaterBtn: actions.later, deletePageBtn: actions.delete,
    })) $<HTMLButtonElement>(id).disabled = !enabled;
    $("pagePhotoTools").hidden = !actions.photos;
    pageMenuButton.disabled = !pg;
    // While checking, the same button leads back, also from a page that is not recognised yet.
    const toggle = $<HTMLButtonElement>("checkTextBtn");
    if (checking()) toggle.disabled = false;
    toggle.dataset.t = checking() ? "backToBook" : "editSummary"; toggle.textContent = t(toggle.dataset.t);
    const position = $("checkPage"), where = checking() && pg ? `${t("page")} ${t("pageOf", { a: cur + 1, b: pages.length })}` : "";
    position.hidden = !where;
    if (position.textContent !== where) position.textContent = where;   // Announced only when the page changes.
    renderCheckActions(pg, actions.crop);
    $("deletePageBtn").title = actions.delete ? t("deletePage") : t("deleteOnlyPage");
  }
  // The workshop's book actions sit in one "Book ⋯" menu (#206). Deleting asks to be tapped again
  // in the open menu; closing the menu takes the question back.
  const disarmDelete = () => { $("delBookBtn").classList.remove("armed"); $("delBookBtn").textContent = t("deleteBook"); };
  const bookMenu = new MenuButton($<HTMLButtonElement>("bookMenuBtn"), $("bookMenu"), {
    keepOpen: item => item.id === "delBookBtn",
    closed: disarmDelete,
  });
  $<HTMLButtonElement>("delBookBtn").onclick = () => {
    const b = $<HTMLButtonElement>("delBookBtn");
    if (!b.classList.contains("armed")) { b.classList.add("armed"); b.textContent = t("confirmDelete"); return; }
    bookMenu.close(); deleteBook();
  };
  $("bookReadingSetupBtn").onclick = () => showSettings(true, true);
  // Book settings and reading tips are small dialogs from the menu. The menu has already put focus
  // on its button, so closing a dialog (Close or Escape) returns there.
  const bookDialogs = [...document.querySelectorAll<HTMLDialogElement>(".book-dialog")];
  for (const d of bookDialogs) d.querySelector<HTMLButtonElement>(".close")!.onclick = () => d.close();
  const closeBookDialogs = () => { for (const d of bookDialogs) if (d.open) d.close(); };
  $("bookSettingsBtn").onclick = () => $<HTMLDialogElement>("bookSettings").showModal();
  $("tipsBtn").onclick = () => $<HTMLDialogElement>("adultTips").showModal();

  // Text -> HTML with word and syllable spans. Also record character offsets for reading aloud.
  const WORD = /[\p{L}\p{M}·]+(?:-[\p{L}\p{M}·]+)*/gu;
  // Word syllables: “·” marks a fixed boundary from the book or user; “-” is an actual hyphen.
  // Each part is also split automatically.
  function wordSyllables(raw: string, lang: string): string[] {
    const out: string[] = [];
    raw.split("-").forEach((piece, k, all) => {
      const sy = piece.split("·").filter(Boolean).flatMap(x => Silben.silben(x, lang));
      if (k < all.length - 1 && sy.length) sy[sy.length - 1] += "-";
      out.push(...sy);
    });
    return out;
  }
  function buildText(text: string, lang: string, interactive = true): { ps: HTMLParagraphElement[]; speech: Speech } {
    const ps: HTMLParagraphElement[] = [];
    const plainParts: string[] = [];
    let wordIndex = 0;
    const wordPos: Speech["wordPos"] = [];
    text.split(/\n\s*\n/).forEach((marked) => {
      const p = document.createElement("p");
      let last = 0;
      // Strip asterisks from *bold* sections and record their positions.
      const bold: boolean[] = [];
      let para = "", on = false;
      for (const ch of marked) { if (ch === "*") { on = !on; continue; } para += ch; bold.push(on); }
      const plain = para.replace(/\n/g, " ").replace(/·/g, "");
      for (const m of para.replace(/\n/g, " ").matchAll(WORD)) {
        if (m.index! > last) p.append(para.replace(/\n/g, " ").slice(last, m.index));
        const raw = m[0];
        const word = raw.replace(/·/g, "");
        const morph = shownMode() === "morf" ? wordSet(lang) : null;
        const mparts = morph ? morphParts(raw.replace(/·/g, ""), w => morph.has(w)) : null;
        const parts = mparts ? mparts.map(x => x.text) : wordSyllables(raw, lang);
        const w = document.createElement("span");
        // "plain": no syllable colours or arcs on this word (only long words get them, if chosen).
        const plain = !mparts && !marksSyllables(parts.length, S.sylWords === "lange");
        w.className = "w" + (bold[m.index!] ? " b" : "") + (plain ? " plain" : ""); w.dataset.word = word; w.dataset.i = String(wordIndex++);
        if (interactive && S.practice === "an") { w.tabIndex = 0; w.setAttribute("role", "button"); w.setAttribute("aria-label", word); w.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); practice.choose(Number(w.dataset.i)); } }; }
        parts.forEach((sil, i) => {
          const s = document.createElement("span");
          s.className = "s s" + (i % 2) + (sil.length < 2 ? " tiny" : "") + (mparts?.[i].suffix ? " suf" : ""); s.textContent = sil;
          w.append(s);
        });
        p.append(w);
        last = m.index! + raw.length;
      }
      if (last < para.length) p.append(para.slice(last));
      ps.push(p);
      plainParts.push(plain);
    });
    // Character offsets in the text to be read aloud.
    const full = plainParts.join("\n");
    let idx = 0;
    for (const m of full.matchAll(WORD)) wordPos.push({ start: m.index!, end: m.index! + m[0].length, i: idx++ });
    return { ps, speech: { full, wordPos } };
  }

  /** Short-line mode: insert line breaks between words in a paragraph. */
  function shortLines(p: HTMLParagraphElement) {
    const ws = [...p.querySelectorAll<HTMLElement>(".w")];
    const sepOf = (w: HTMLElement) => (w.nextSibling && w.nextSibling.nodeType === Node.TEXT_NODE ? w.nextSibling.textContent || "" : "");
    const breaks = shortLineBreaks(ws.map(sepOf));
    ws.forEach((w, i) => {
      if (!breaks[i]) return;
      const tn = w.nextSibling;
      if (tn && tn.nodeType === Node.TEXT_NODE) {
        const m = (tn.textContent || "").match(/^(\S*)\s*([\s\S]*)$/)!;
        tn.textContent = m[1];
        (tn as Text).after(document.createElement("br"), ...(m[2] ? [document.createTextNode(m[2])] : []));
      } else w.after(document.createElement("br"));
    });
    p.classList.add("short");
  }
  // ---------- Reading together: open questions for the adult ----------
  // The questions open from a button in the reading bar, above its controls: the adult asks for them,
  // and the page is fitted above them, so they never take the child's page (#215).
  let togetherOpen = false;
  function renderTogether() {
    const pg = pages[cur];
    const button = $<HTMLButtonElement>("togetherBtn"), box = $("together");
    button.hidden = S.together !== "an" || !pg || pg.status !== "done" || atEnd;
    if (button.hidden) togetherOpen = false;
    button.setAttribute("aria-expanded", String(togetherOpen));
    box.hidden = !togetherOpen;
    if (box.hidden) return;
    const ul = $("togetherQs"); ul.innerHTML = "";
    for (const q of pageQuestions(pg.lang, cur, pg.question)) { const li = document.createElement("li"); li.textContent = q; ul.append(li); }
    // What is typed stays until it is saved, also when the page is drawn again.
    const typed = pg.owner?.drafts.latest("question", pg.id)?.text ?? pg.question ?? "";
    $<HTMLInputElement>("ownQ").value = typed;
    $("ownQRow").hidden = typed.trim() === (pg.question || "");
  }
  $<HTMLButtonElement>("togetherBtn").onclick = () => { togetherOpen = !togetherOpen; renderTogether(); };
  function closeTogether() { togetherOpen = false; renderTogether(); $<HTMLButtonElement>("togetherBtn").focus(); }
  $<HTMLButtonElement>("ownQBtn").onclick = () => {
    const row = $("ownQRow"); row.hidden = !row.hidden;
    if (!row.hidden) $<HTMLInputElement>("ownQ").focus();
  };
  function saveOwnQ() {
    const pg = pages[cur]; if (!pg) return;
    const text = $<HTMLInputElement>("ownQ").value;
    pg.question = text.trim(); touchPage(pg);
    saveChange({ pages: [pg], typed: pg.owner?.drafts.type("question", text, pg.id) }); renderTogether();
  }
  $<HTMLInputElement>("ownQ").oninput = e => {
    const pg = pages[cur], text = val(e), typed = pg?.owner?.drafts.type("question", text, pg.id);
    if (typed && text.trim() === (pg.question || "")) saveChange({ pages: [pg], typed });   // Nothing is left to be saved by hand.
  };
  $<HTMLInputElement>("ownQ").onkeydown = e => { if (e.key === "Enter") saveOwnQ(); };
  $<HTMLButtonElement>("ownQSave").onclick = saveOwnQ;

  // ---------- Word parts (morphemes), currently Danish only ----------
  const MORPH_LANGS = ["da"];
  const wordSets: Record<string, Set<string>> = {};
  const wordsLoading: Record<string, Promise<Set<string>>> = {};
  /** The word list for a language; every caller waits for the same one. */
  function loadWords(lang: string): Promise<Set<string>> {
    wordsLoading[lang] ??= loadScript(`lang/${lang}-words.js`).then(() => (wordSets[lang] = new Set((window.WORDS?.[lang] || "").split("\n"))));
    wordsLoading[lang].catch(() => { delete wordsLoading[lang]; });
    return wordsLoading[lang];
  }
  let morphWaiting = false;
  /** Word list for the language, or null if not loaded yet. */
  function wordSet(lang: string): Set<string> | null { return wordSets[lang] || null; }
  /** In word-parts mode, load the word list and render again; notify if the language is unavailable. */
  function morphCheck(notify = true) {
    if (shownMode() !== "morf") return;
    const lang = pages[cur]?.lang || S.lang;
    if (!MORPH_LANGS.includes(lang)) { if (notify) toast(t("morfOnlyDa")); return; }
    if (wordSets[lang] || morphWaiting) return;
    morphWaiting = true;
    loadWords(lang).then(() => { if (pages[cur]) render(); }).catch(() => toast(t("morfFail"))).finally(() => { morphWaiting = false; });
  }

  const isPageMode = (pg: Page | undefined): boolean => !!(S.view === "side" && pg?.status === "done" && pg.clean && pg.paras && pg.paras.length > 0);

  // Display a recognized page as a book page or plain text.
  let speech: Speech | null = null;   // Read-aloud data for the displayed page.
  const guide = new ReadingGuide($("reader"), t, stopSpeech, w => { stopSpeech(); if (S.practice === "an") practice.choose(Number(w.dataset.i)); else sayWord(w); });
  $("guideControls").append($("guideTools"));
  $("guideBtn").onclick = () => {
    S.guide = S.guide === "aus" ? (S.guideLast === "line" ? "line" : "ruler") : "aus";
    guide.configure(S.guide, `${book?.id}/${pages[cur]?.id || cur}`);
    applySettings();
  };
  const practice = new PracticeView(t, () => ({ reader: prof!.active, book: book?.id || "", pages: pages.map(p => ({ ...p, id: p.id || (book?.demo ? "sample-page" : undefined) })), current: cur }), stopSpeech, (word, lang) => { stopSpeech(); speak(word, null, undefined, false, lang); }, index => { leaveQuestion(); cur = index; render(); savePlace(); }, storageFail);
  $("practiceOpen").onclick = () => practice.open();
  const phraseEditor = new PhraseEditor(t, stopSpeech);
  const ocrRegionEditor = new OcrRegionsEditor(t, stopSpeech);
  const batchCandidates = () => pages.map(pg => ({ pg, source: !!(pg.photo || pg.photoBlob), manualEdits: pg.manualEdits !== false || !!pg.paras?.some(pa => pa.place) || !!pg.ocrRegions?.length || !!pg.phraseCues, busy: pg.status === "wait" || pg.status === "ocr" }));
  const bookRecognition = new BookRecognitionView(t, include => planRecognition(batchCandidates(), include), reprocessBook, () => { returnCheck.free(); });
  $("reprocessBookBtn").onclick = () => {
    const open = () => { stopSpeech(); bookRecognition.open(); };
    if (bookRecognition.running) open(); else whenCurrent(open, false);
  };
  $("ocrRegionsBtn").onclick = () => whenCurrent(async () => {
    const pg = pages[cur]; if (!pg || (pg.status !== "done" && pg.status !== "error")) return;
    const source = pg.canvas || pg.inputBlob; if (!source) return;
    const image = source instanceof HTMLCanvasElement ? source : await blobToCanvas(source);
    if (pg !== pages[cur] || (pg.canvas || pg.inputBlob) !== source || isRemoved(pg) || isDeleting(pg.owner?.bookId)) return;
    ocrRegionEditor.open(image, pg.ocrRegions, regions => { touchPage(pg); pg.ocrRegions = regions; restartOcr(pg); });
  });
  $("phraseEdit").onclick = () => whenCurrent(() => { const pg = pages[cur]; if (pg?.status === "done") phraseEditor.open(pg.text, pg.lang, pg.phraseCues, cues => { pg.manualEdits = true; touchPage(pg); pg.phraseCues = cues; S.view = "tekst"; saveChange({ pages: [pg] }); applySettings(); render(); }); });
  $("phraseToggle").onclick = () => { S.phrases = S.phrases === "an" ? "aus" : "an"; if (S.phrases === "an") S.lines = "normal"; applySettings(); render(); };
  function renderContent(pg: Page) {
    const rd = $("reader");
    const built = buildText(pg.text, pg.lang);
    const ps = built.ps;
    rd.innerHTML = ""; speech = built.speech;
    $("sizeHint").hidden = true;   // Only the book page can lack room for the wished size (fitPage).
    const page = isPageMode(pg);
    rd.classList.toggle("pagemode", page);
    if (!page && S.phrases === "an" && S.lines !== "kort") renderPhraseCues(ps, phraseBoundaries(pg.text, pg.phraseCues));
    if (!page) { ps.forEach(p => { if (S.lines === "kort") shortLines(p); rd.append(p); }); return; }

    const pv = buildPageView(pg, ps);
    const img = pv.querySelector("img")!;
    rd.append(pv);
    const go = () => requestAnimationFrame(() => fitPage());
    if (moving) addGrips();
    if (img.complete) go(); else img.onload = go;
    if (document.fonts) document.fonts.ready.then(go);
  }


  // Book-page image with the original text painted over and text boxes in its place.
  function buildPageView(pg: Page, ps: HTMLParagraphElement[]): HTMLDivElement {
    const W = pg.workW!, H = pg.workH!, paras = pg.paras!;
    const pv = document.createElement("div"); pv.className = "pageview";
    pv.style.setProperty("--ar", String(W / H));   // Lets CSS fit the whole page on screen.
    const img = new Image(); img.src = pg.clean!; img.alt = ""; pv.append(img);
    paras.forEach((pa, i) => {
      const box = document.createElement("div");
      box.className = "tbox" + (pa.busy ? " busy" : "");
      const pad = pa.place ? 0 : pa.lh * 0.3, g = pa.place || pa.grow || pa.bbox;
      box.dataset.i = String(i);
      const x0 = Math.max(0, g.x0 - pad), y0 = Math.max(0, g.y0 - pad);
      const x1 = Math.min(W, g.x1 + pad), y1 = Math.min(H, g.y1 + pad);
      box.dataset.lh = String(pa.lh / H);
      box.dataset.lines = String(pa.lines?.length || 1);
      box.dataset.manual = String(hasCustomSize(pa, W, H));
      Object.assign(box.style, { left: x0 / W * 100 + "%", top: y0 / H * 100 + "%", width: (x1 - x0) / W * 100 + "%", height: (y1 - y0) / H * 100 + "%" });
      // Text on a picture: a soft halo where the picture was inpainted, otherwise its own panel.
      if (pa.inpainted && pa.rgb) box.style.textShadow = halo(pa.rgb);
      else if (pa.busy && pa.bg) box.style.background = pa.bg;
      const own = i === paras.length - 1 ? ps.slice(i) : ps.slice(i, i + 1);
      const text = document.createElement("div"); text.className = "tbox-text";
      own.forEach(p => text.append(p));
      box.append(text);
      pv.append(box);
    });
    return pv;
  }

  // ---------- Moving text boxes (under text editing) ----------
  let moving = false;
  function addGrips() {
    $("reader").querySelectorAll<HTMLElement>(".pageview .tbox").forEach(b => {
      if (!b.querySelector(".grip")) { const g = document.createElement("span"); g.className = "grip"; b.append(g); }
    });
  }
  function setMoving(on: boolean) {
    moving = on;
    $("reader").classList.toggle("moving", on);
    if (on) addGrips(); else $("reader").querySelectorAll(".grip").forEach(g => g.remove());
    $<HTMLButtonElement>("moveBtn").querySelector("span")!.textContent = t(on ? "moveDone" : "moveBoxes");
    $<HTMLButtonElement>("moveBtn").classList.toggle("on", on);
  }
  /** Text boxes are on the typeset page: tools for them first leave the check view. */
  const showTypeset = () => { if (checking()) { showScreen({ kind: "overview" }); render(); } };
  $<HTMLButtonElement>("moveBtn").onclick = () => {
    showTypeset();
    setMoving(!moving);
    if (moving) { stopSpeech(); toast(t("moveHint"), 4000); }
  };
  $<HTMLButtonElement>("resetPlaceBtn").onclick = () => {
    const pg = pages[cur]; if (!pg?.paras) return;
    pg.manualEdits = true; touchPage(pg);
    pg.paras.forEach(pa => { delete pa.place; });
    saveChange({ pages: [pg] }); if (checking()) showScreen({ kind: "overview" }); render();
  };
  /** Current box bounds in image coordinates, converted from its percentage position. */
  function boxRect(el: HTMLElement, W: number, H: number) {
    const pc = (v: string) => parseFloat(v) / 100;
    const x0 = pc(el.style.left) * W, y0 = pc(el.style.top) * H;
    return { x0, y0, x1: x0 + pc(el.style.width) * W, y1: y0 + pc(el.style.height) * H };
  }
  $("reader").addEventListener("pointerdown", e => {
    if (!moving) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>(".pageview .tbox");
    const pg = pages[cur];
    if (!el || !pg?.paras || !pg.workW || !pg.workH) return;
    e.preventDefault();
    const W = pg.workW, H = pg.workH, pa = pg.paras[Number(el.dataset.i)];
    const pv = el.parentElement!;
    const mode = (e.target as HTMLElement).classList.contains("grip") ? "resize" : "move";
    const start = boxRect(el, W, H), sx = e.clientX, sy = e.clientY;
    let cur0 = start;
    el.setPointerCapture(e.pointerId); el.classList.add("dragging");
    const onMove = (ev: PointerEvent) => {
      const k = W / pv.clientWidth;
      cur0 = dragBox(start, (ev.clientX - sx) * k, (ev.clientY - sy) * k, mode, { W, H });
      Object.assign(el.style, { left: cur0.x0 / W * 100 + "%", top: cur0.y0 / H * 100 + "%", width: (cur0.x1 - cur0.x0) / W * 100 + "%", height: (cur0.y1 - cur0.y0) / H * 100 + "%" });
    };
    const onUp = () => {
      el.removeEventListener("pointermove", onMove); el.removeEventListener("pointerup", onUp); el.removeEventListener("pointercancel", onUp);
      el.classList.remove("dragging");
      if (isRemoved(pg)) return;   // Another tab was first meanwhile.
      if (isDeleting(pg.owner?.bookId)) { render(); return; }   // The box goes back to its place.
      if (pa && (cur0.x0 !== start.x0 || cur0.y0 !== start.y0 || cur0.x1 !== start.x1 || cur0.y1 !== start.y1)) {
        pg.manualEdits = true; touchPage(pg); pa.place = cur0; el.dataset.manual = String(hasCustomSize(pa, W, H)); saveChange({ pages: [pg] });
        renderPageTools();
        fitPage();
      }
    };
    el.addEventListener("pointermove", onMove); el.addEventListener("pointerup", onUp); el.addEventListener("pointercancel", onUp);
  });

  // Choose a font size for each box that fits the area of the original text.
  /**
   * Fit the text boxes of the book page on screen to the reader's text size: as large as wished
   * where the page has room. Says in the settings when it has not.
   */
  function fitPage() {
    const reader = $("reader");
    // The bar's height also places the settings sheet above it, in the workshop too. The finish step has no bar.
    const bar = $("dock").getBoundingClientRect().height;
    if (bar) document.documentElement.style.setProperty("--reading-controls-height", bar + "px");
    if (!$("app").hidden) {
      const dock = $("dock").getBoundingClientRect();
      if (reader.classList.contains("pagemode") || reader.classList.contains("comparing")) {
        const top = reader.getBoundingClientRect().top + window.scrollY;
        reader.style.setProperty("--available-page-height", Math.max(1, dock.top - top - 4) + "px");
      }
    }
    $("sizeHint").hidden = !fitBoxes(document, S.size) || !$("reader").classList.contains("pagemode");
    if (pageMenu.isOpen) fitPageMenu();
    guide.refresh();
  }

  /**
   * Fit the text of each book-page box: the largest size that fits, equal text equal and headings
   * larger (harmonizeSizes), and with a `target` no larger than that size for the body text.
   * Returns whether the boxes have no room for the target.
   */
  function fitBoxes(root: ParentNode = document, target?: number): boolean {
    const sizes = new Map<HTMLElement, number>();
    const boxes = [...root.querySelectorAll<HTMLElement>(".pageview .tbox")];
    const fits = (box: HTMLElement) => {
      const text = box.querySelector<HTMLElement>(".tbox-text")!;
      // Scroll sizes are rounded to whole pixels and omit the bows' negative bottom offset.
      // Keep the final line and its complete bow inside the actual clipping boundary.
      const last = text.lastElementChild;
      const syllable = text.querySelector(".w:not(.plain) .s");
      const bow = syllable ? Math.max(0, -parseFloat(getComputedStyle(syllable, "::after").bottom) || 0) : 0;
      return text.scrollHeight <= text.clientHeight + 1 && text.scrollWidth <= text.clientWidth + 1
        && (!bow || !last || last.getBoundingClientRect().bottom + bow <= text.getBoundingClientRect().bottom);
    };
    /** Spacing of one box, from the default (k = 0) to the reader's (k = 1). */
    const space = (box: HTMLElement, k: number) => {
      const sp = boxSpacing(S.ls, S.lh, k);
      box.style.setProperty("--ls", sp.ls + "em");
      box.style.setProperty("--lh-box", String(sp.lh));
      box.style.setProperty("--ws-box", sp.ws + "em");
    };
    // 1. The largest size that fits each box with the default spacing.
    boxes.forEach(box => {
      const h = box.clientHeight, w = box.clientWidth;
      if (!h || !w) return;
      space(box, 0);
      // Limit the size to a little over twice the original text size.
      const maxFs = box.dataset.manual === "true" ? h : parseFloat(box.dataset.lh || "1") * (box.parentElement?.clientHeight || h) * 2.4;
      // A short landscape viewport can scale a box below 4 px; it must still fit completely.
      let lo = 0, hi = Math.max(8, Math.min(h, maxFs));
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) / 2;
        box.style.fontSize = mid + "px";
        if (fits(box)) lo = mid; else hi = mid;
      }
      box.style.fontSize = lo + "px";
      sizes.set(box, lo);
    });
    // 2. Equal text equal, headings larger, and the body text no larger than the wished size.
    const fitted = harmonizeSizes(boxes.map(b => ({ lh: parseFloat(b.dataset.lh || "0"), fit: sizes.get(b) || 0, lines: Number(b.dataset.lines) || 1, manual: b.dataset.manual === "true" })));
    const scaled = target ? scaleToTarget(fitted, boxes.map(b => (b.textContent || "").length), target, boxes.map(b => b.dataset.manual === "true")) : { sizes: fitted, limited: false };
    // 3. The reader's spacing, as far as it fits at that size: a full box keeps its text size.
    let reduced = false;
    boxes.forEach((box, i) => {
      if (!sizes.has(box)) return;
      box.style.fontSize = scaled.sizes[i] + "px";
      space(box, 1);
      if (fits(box)) return;
      reduced = true;
      let lo = 0, hi = 1;
      for (let k = 0; k < 8; k++) { const mid = (lo + hi) / 2; space(box, mid); if (fits(box)) lo = mid; else hi = mid; }
      space(box, lo);
    });
    return scaled.limited || reduced;
  }
  let fitT = 0;
  const fitObserver = new ResizeObserver(() => { clearTimeout(fitT); fitT = window.setTimeout(() => fitPage(), 60); });
  for (const id of ["reader", "dock", "app"]) fitObserver.observe($(id));
  window.addEventListener("resize", () => fitPage());

  // Remove the original text from the photo (src/erase.ts): painted over on plain paper,
  // inpainted on illustrations when OpenCV is available. Then let boxes on plain paper grow.
  function erasePage(canvas: HTMLCanvasElement, paras: Para[], cv: CV | null, whole: boolean): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = canvas.width; c.height = canvas.height;
    const img = canvas.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    eraseText(img, paras, cv, whole);
    c.getContext("2d")!.putImageData(img, 0, 0);
    growBoxes(img.data, c.width, c.height, paras);
    return c;
  }

  // Expand boxes on plain backgrounds into free space beside and below them
  // to fit the wider, larger replacement text without covering illustrations.
  function growBoxes(px: Uint8ClampedArray, W: number, H: number, paras: Para[]) {
    const plain = (x0: number, y0: number, x1: number, y1: number, rgb: number[]): boolean => {
      x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0));
      x1 = Math.min(W - 1, Math.round(x1)); y1 = Math.min(H - 1, Math.round(y1));
      if (x1 <= x0 || y1 <= y0) return false;
      let n = 0, bad = 0;
      for (let y = y0; y <= y1; y += 3) for (let x = x0; x <= x1; x += 3) {
        const i = (y * W + x) * 4; n++;
        if (Math.abs(px[i] - rgb[0]) + Math.abs(px[i + 1] - rgb[1]) + Math.abs(px[i + 2] - rgb[2]) > 60) bad++;
      }
      return bad / n < 0.01;
    };
    paras.forEach((pa, i) => {
      pa.grow = { ...pa.bbox };
      if (pa.busy) return;
      const b = pa.grow, gap = pa.lh * 0.8;
      // Expand rightward to at most the same margin as on the left.
      const right = Math.max(b.x1, W - b.x0);
      if (right > b.x1 && plain(b.x1 + 2, b.y0, right, b.y1, pa.rgb!)) b.x1 = right;
      // Expand downward in steps until reaching an illustration, other text or the page edge.
      const others = paras.filter((o, j) => j !== i && o.bbox.y0 > b.y1 && o.bbox.x0 < b.x1 && o.bbox.x1 > b.x0);
      const limit = Math.min(H - Math.max(b.x0 * 0.6, gap), ...others.map(o => o.bbox.y0 - gap));
      const step = pa.lh * 0.5;
      while (b.y1 + step <= limit && plain(b.x0, b.y1 + 2, b.x1, b.y1 + step, pa.rgb!)) b.y1 += step;
    });
  }

  const ocrOpts = () => ({ bookSyllables: S.hyph === "bog" });
  // Rebuild page text from raw OCR, for example after changing the book-hyphen setting.
  function retext(pg: Page) {
    if (pg.paras && pg.paras.length) {
      pg.paras.forEach(pa => { pa.text = Layout.cleanOcr(pa.raw, ocrOpts()); });
      pg.text = pg.paras.map(pa => pa.text).join("\n\n");
    } else if (pg.rawText != null) {
      pg.text = Layout.cleanOcr(pg.rawText, ocrOpts());
    }
  }


  // After editing, assign paragraphs back to the page text boxes.
  function syncParas(pg: Page) {
    if (!pg.paras) return;
    const parts = pg.text.split(/\n\s*\n/);
    pg.paras.forEach((pa, i) => { pa.text = i === pg.paras!.length - 1 ? parts.slice(i).join("\n\n") : parts[i] || ""; });
  }

  function hasText(pg: Page) { return pg.status === "done" && !!pg.text?.trim(); }
  /** Reading a page without text to read (only a picture, failed or not recognised yet): its photo is the page. */
  function readsPicture(pg: Page | undefined) { return document.body.classList.contains("reading") && !!pg && !hasText(pg); }

  /** The page photo as the page, with a calm sign while the page is still being prepared. */
  function renderPicture(pg: Page) {
    const rd = $("reader");
    rd.classList.remove("comparing", "pagemode");
    rd.innerHTML = ""; speech = null;
    const pending = pg.status === "wait" || pg.status === "ocr";
    if (!pg.img) {
      // No photo to show: only the sign while the page is prepared, otherwise an empty page.
      if (pending) { const box = document.createElement("div"); box.className = "page-wait-alone"; box.append(waitSign()); rd.append(box); }
      return;
    }
    rd.classList.add("pagemode");
    const pv = document.createElement("div"); pv.className = "pageview";
    const img = new Image(); img.alt = t("origAlt");
    const fit = () => { pv.style.setProperty("--ar", String(img.naturalWidth / img.naturalHeight || 0.75)); fitPage(); };
    img.onload = fit; img.src = pg.img;
    pv.append(img);
    if (pending) pv.append(waitSign());
    rd.append(pv);
    if (img.complete) requestAnimationFrame(fit);
  }
  /** The logo's syllable arcs drawing themselves (still with reduced motion); no words for the child to read. */
  function waitSign() {
    const sign = document.createElement("div");
    sign.className = "page-wait"; sign.setAttribute("role", "status"); sign.setAttribute("aria-label", t("preparing"));
    sign.innerHTML = `<svg viewBox="0 0 34 20" aria-hidden="true"><path d="M3 5a7 7 0 0 0 14 0"/><path d="M17 5a7 7 0 0 0 14 0"/></svg>`;
    return sign;
  }

  /** The calm end of the book (#202): the title, "The end" and two choices. No score, no sound, no animation. */
  function renderEnd() {
    const rd = $("reader");
    rd.classList.remove("comparing", "pagemode");
    rd.innerHTML = ""; speech = null;
    const end = document.createElement("section");
    end.className = "book-end"; end.setAttribute("aria-labelledby", "bookEndTitle");
    if (book?.title) { const title = document.createElement("p"); title.className = "book-end-book"; title.textContent = book.title; end.append(title); }
    const heading = document.createElement("h2"); heading.id = "bookEndTitle"; heading.textContent = t("endTitle");
    const books = document.createElement("button"); books.className = "book-end-books"; books.textContent = t("endBooks");
    books.onclick = () => goHome();
    const again = document.createElement("button"); again.className = "btn-ghost"; again.textContent = t("endAgain");
    again.onclick = () => { leaveQuestion(); atEnd = false; cur = 0; render(); savePlace(); };
    end.append(heading, books, again);
    rd.append(end);
  }

  function showStatus(html: string) {
    $("reader").classList.remove("pagemode", "comparing");
    $("reader").innerHTML = `<div class="status">${html}</div>`;
    speech = null;
  }

  /**
   * The page itself takes the focus in place of a word that is gone. It can only be focused as long as it holds
   * the focus: otherwise a click on the page would put a focus frame around it at the next key.
   */
  function focusPage() { $("reader").tabIndex = -1; $("reader").focus({ preventScroll: true }); }
  // Leaving the browser window is a blur as well, but the page is still the active element then. When its book is
  // closed before the window is back, no other blur follows: render() releases the page before it is seen again.
  function releasePage() { if (document.activeElement !== $("reader")) $("reader").removeAttribute("tabindex"); }
  $("reader").addEventListener("blur", releasePage);

  let drawnPage = "";   // The page the words on screen belong to.
  function render() {
    ocrRegionEditor.close();
    phraseEditor.close();
    practice.close();
    pageMenu.close(); renderPageTools();
    const phrasePage = pages[cur];
    const phraseToggle = $<HTMLButtonElement>("phraseToggle");
    phraseToggle.hidden = view !== "read" || atEnd || !phrasePage || phrasePage.status !== "done" || isPageMode(phrasePage) || !phraseBoundaries(phrasePage.text, phrasePage.phraseCues).length;
    phraseToggle.setAttribute("aria-pressed", String(S.phrases === "an"));
    phraseToggle.classList.toggle("on", S.phrases === "an");
    $("practiceOpen").hidden = S.practice !== "an" || view !== "read" || pages[cur]?.status !== "done" || atEnd;
    const pg = pages[cur];
    $<HTMLButtonElement>("correctPageBtn").disabled = pg?.status !== "done";
    $("readingTitle").textContent = book?.demo ? t("sampleTitle") : book?.title || t("untitled");
    renderTitle(); renderSampleBar();
    if (!$("app").hidden) syncLocation();
    // A page that is not ready shows its status in place of the text.
    const editing = checking() && pg?.status === "done";
    $("edit").hidden = !editing;
    $("reader").hidden = editing;
    if (!pg) { showStatus(t("noText")); renderThumbs(); return; }
    $<HTMLTextAreaElement>("text").disabled = pg.status !== "done";
    $("count").textContent = t("pageOf", { a: cur + 1, b: pages.length });
    $<HTMLButtonElement>("delBookBtn").hidden = !book || !!book.demo;
    $<HTMLButtonElement>("exportBtn").hidden = !book || !!book.demo;
    $("bookMenuSeparator").hidden = $("delBookBtn").hidden;
    $<HTMLButtonElement>("prev").disabled = $<HTMLButtonElement>("edgePrev").disabled = !turnTo("prev");
    $<HTMLButtonElement>("next").disabled = $<HTMLButtonElement>("edgeNext").disabled = !turnTo("next");
    if (textShown && !editable(pg)) textShown = null;   // From here on, neither the photo nor the text on screen is the one it names.
    renderPhoto(pg);
    const pageView = pg.status === "done" && isPageMode(pg) && !comparing && !checking();
    if (!pageView) setMoving(false);
    stopSpeech();
    renderTogether();
    morphCheck(false);
    // The words below are drawn again: a keyboard reader stays at their word, but never lands on a word of another page.
    const drawn = `${book?.id}/${pg.id || cur}`;
    if (drawn !== drawnPage && focusedWord($("reader"))) focusPage();
    drawnPage = drawn;
    const focused = focusedWord($("reader"));
    if (atEnd) {
      renderEnd();
      $<HTMLButtonElement>("readBtn").disabled = true;
    } else if (pg.status === "done" && comparing && pg.img) {
      const rd = $("reader");
      rd.classList.remove("pagemode"); rd.classList.add("comparing");
      rd.innerHTML = ""; speech = null;
      const im = new Image(); im.className = "origfull"; im.src = pg.img; im.alt = t("origAlt"); rd.append(im);
      $<HTMLTextAreaElement>("text").value = pg.text;
      $<HTMLButtonElement>("readBtn").disabled = true;
    } else if (view === "read" && !hasText(pg)) {
      // Reading shows no hints for adults and no errors: the child sees the page photo (#216).
      renderPicture(pg);
      $<HTMLTextAreaElement>("text").value = pg.status === "done" ? pg.text : "";
      $<HTMLButtonElement>("readBtn").disabled = true;
    } else if (editing) {
      $("reader").innerHTML = ""; speech = null;   // Drawn again when the adult leaves the check view.
      const text = textField(pg);
      if (text.value !== pg.text) { text.value = pg.text; text.scrollTop = 0; }
      textShown = { pg, photo: photoOf(pg), recognition: pg.recognition };
      $<HTMLButtonElement>("readBtn").disabled = true;
    } else if (pg.status === "done") {
      $("reader").classList.remove("comparing");
      renderContent(pg);
      $<HTMLTextAreaElement>("text").value = pg.text;
      $<HTMLButtonElement>("readBtn").disabled = !pg.text;
      if (!pg.text) showStatus(t("noText"));
    } else if (pg.status === "error") {
      showStatus(t("ocrFailed") + "<br>" + (pg.error || ""));
      $<HTMLTextAreaElement>("text").value = ""; $<HTMLButtonElement>("readBtn").disabled = true;
    } else {
      const pct = Math.round((pg.progress || 0) * 100);
      showStatus(`<span>${t(pg.status === "wait" ? "waiting" : pg.stage || "recognizing")}</span><div class="bar"><i style="width:${pct}%"></i></div>`);
      $<HTMLButtonElement>("readBtn").disabled = true;
    }
    applySettings();
    renderThumbs();
    guide.configure(view === "read" && pg.status === "done" && !comparing && !atEnd ? S.guide : "aus", drawn);
    if (focused) refocusWord(focused, $("reader"), focusPage);
    releasePage();
  }

  /** The page's photo beside its text; never another page's or an earlier one. */
  function renderPhoto(pg: Page) {
    if (pg.img) $<HTMLImageElement>("origImg").src = pg.img; else $("origImg").removeAttribute("src");
    $<HTMLButtonElement>("compareBtn").hidden = !pg.img;
  }

  /** The page whose text the check view was last drawn with, and the photo and recognition that text is from. */
  let textShown: { pg: Page; photo: object | null; recognition: string | undefined } | null = null;
  const photoOf = (pg: Page) => pg.canvas ?? pg.inputBlob ?? null;
  /**
   * Text on screen belongs to one photo of one page. With another photo it can be neither edited nor confirmed, at
   * once and however much of the change could be drawn. While the same photo is read again, a correction still counts.
   */
  const editable = (pg: Page) => textShown?.pg === pg && textShown.photo === photoOf(pg);
  /** Only the text of the latest recognition can be confirmed, and only as it is on screen. The field has line ends of its own. */
  const confirmable = (pg: Page) => editable(pg) && textShown?.recognition === pg.recognition
    && $<HTMLTextAreaElement>("text").value === pg.text.replace(/\r\n?/g, "\n");

  /**
   * The text field for checking a page. Every page and photo gets a new one: the browser keeps what can be undone, the
   * selection and the scroll position with the field, and Undo would put one page's text into another.
   */
  function textField(pg: Page) {
    const old = $<HTMLTextAreaElement>("text");
    if (editable(pg)) return old;
    const focused = document.activeElement === old, field = old.cloneNode() as HTMLTextAreaElement;
    field.oninput = old.oninput;
    old.replaceWith(field);
    if (focused) field.focus();
    return field;
  }

  /** The state of a page in words, as the workshop's page list shows it. */
  const PAGE_STATES: Record<PageState, string> = { waiting: "waiting", recognising: "recognizing", ready: "pageReady", checked: "pageChecked", failed: "ocrFailed" };
  const pageStatus = (pg: Page) => t(PAGE_STATES[pageState(pg)]);
  /** What the page list last brought into view: the page, its place in the book and the view with its own layout. */
  let revealed: { pg?: Page; at?: number; checking?: boolean } = {};
  /** Bring the selected page to the middle of the page list, which scrolls sideways or, beside the page, down (#208). */
  function revealSelected() {
    const box = $("thumbs"), step = box.querySelector("[aria-current]");
    if (!step) return;
    const list = box.getBoundingClientRect(), item = step.getBoundingClientRect();
    box.scrollLeft += item.left + item.width / 2 - (list.left + list.width / 2);
    box.scrollTop += item.top + item.height / 2 - (list.top + list.height / 2);
  }
  window.addEventListener("resize", revealSelected);
  /** The buttons that open the pages, in book order; an unsaved page also has a "Save again" button. */
  const steps = () => [...$("thumbs").querySelectorAll<HTMLElement>(".thumb > button:first-child")];
  /** The pages that say they are not saved, as the page list shows them and as they are now. */
  let unsavedShown = "";
  const unsavedPages = () => pages.filter(isUnsaved).map(pg => pg.id).join();
  function renderThumbs() {
    unsavedShown = unsavedPages();
    renderUnchecked();
    const box = $("thumbs"), { scrollLeft, scrollTop } = box;
    // The list is built again: it stays where the adult scrolled it, and a step opened with the keyboard keeps its focus.
    const focused = steps().indexOf(document.activeElement as HTMLElement);
    box.innerHTML = "";
    if (view !== "workshop") { revealed = {}; return; }   // Only the workshop shows the page list; thumbnails can be large photos.
    pages.forEach((pg, i) => {
      const wrap = document.createElement("div"); wrap.className = "thumb";
      const b = document.createElement("button");
      b.className = i === cur ? "on" : ""; b.title = t("page") + " " + (i + 1);
      if (i === cur) b.setAttribute("aria-current", "step");
      b.innerHTML = pg.img ? `<img src="${pg.img}" alt="">` : `<span class="demo" aria-hidden="true">${icon("pencil")}</span>`;
      const number = document.createElement("span"); number.className = "page-number"; number.textContent = b.title; b.append(number);
      const state = document.createElement("span"); state.className = "recognition"; b.append(state);
      if (isUnsaved(pg)) {
        const unsaved = document.createElement("span"); unsaved.className = "unsaved"; unsaved.textContent = t("notSaved"); b.append(unsaved);
      }
      setThumbStatus(b, pg);
      b.onclick = () => { cur = i; render(); savePlace(); };
      wrap.append(b);
      if (isUnsaved(pg)) {
        const again = document.createElement("button"); again.className = "save-again"; again.textContent = t("saveAgain");
        again.onclick = saveAgainByHand;
        wrap.append(again);
      }
      box.append(wrap);
    });
    const add = document.createElement("button");
    add.type = "button"; add.className = "add"; add.title = t("addPages"); add.setAttribute("aria-label", t("addPages")); add.innerHTML = icon("plus");
    add.querySelector("svg")!.setAttribute("aria-hidden", "true");
    add.onclick = addPagesAtEnd;
    box.append(add);
    if (focused >= 0) steps()[focused]?.focus({ preventScroll: true });
    box.scrollTo(scrollLeft, scrollTop);
    if (revealed.pg === pages[cur] && revealed.at === cur && revealed.checking === checking()) return;
    revealed = { pg: pages[cur], at: cur, checking: checking() };
    revealSelected();
  }
  function setThumbStatus(b: HTMLElement, pg: Page) {
    const status = pageStatus(pg);
    b.setAttribute("aria-label", [b.title, status, isUnsaved(pg) ? t("notSaved") : ""].filter(Boolean).join(", "));
    b.querySelector(".recognition")!.textContent = status;
  }
  /** Show a page's new recognition status without redrawing every thumbnail. */
  function renderThumbStatus(pg: Page) {
    renderUnchecked();
    const b = steps()[pages.indexOf(pg)];
    if (b) setThumbStatus(b, pg);
  }

  /** Where a page-turn button leads from here: another page, the end of the book, or nowhere. */
  function turnTo(to: "prev" | "next") { return finishing() ? null : turn({ page: cur, end: atEnd }, to, pages.length, view === "read"); }
  function turnPage(to: "prev" | "next") {
    const there = turnTo(to);
    if (!there) return;
    leaveQuestion();
    const turned = there.page !== cur;
    cur = there.page; atEnd = there.end;
    render();
    if (turned) savePlace();
    // The button that led here is now disabled; the end's first choice takes the focus.
    if (atEnd) $("reader").querySelector<HTMLButtonElement>(".book-end button")?.focus();
  }
  $<HTMLButtonElement>("prev").onclick = () => turnPage("prev");
  $<HTMLButtonElement>("next").onclick = () => turnPage("next");
  $<HTMLButtonElement>("edgePrev").onclick = () => $<HTMLButtonElement>("prev").click();
  $<HTMLButtonElement>("edgeNext").onclick = () => $<HTMLButtonElement>("next").click();
  // Swipe left or right on the page to turn it; not while moving text boxes.
  let swipe: { x: number; y: number; t: number; id: number } | null = null;
  $("reader").addEventListener("pointerdown", e => {
    swipe = e.pointerType !== "mouse" && e.isPrimary && !moving ? { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId } : null;
  });
  $("reader").addEventListener("pointerup", e => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const to = swipeDirection(e.clientX - swipe.x, e.clientY - swipe.y, e.timeStamp - swipe.t);
    swipe = null;
    if (to) $<HTMLButtonElement>(to).click();
  });
  $("reader").addEventListener("pointercancel", () => { swipe = null; });
  document.addEventListener("keydown", e => {
    if (outdated.open || $("app").hidden) return;   // There is no page to turn: the book read last is still in memory.
    if (e.key === "Escape" && settingsOpen()) { showSettings(false); return; }
    if (e.key === "Escape" && !$("together").hidden) { closeTogether(); return; }
    // Keys in a dialog, a text field or a menu do not turn the page.
    if (document.querySelector("dialog[open]") || (e.target as HTMLElement).closest("textarea, input, select, [contenteditable], [role=menu]")) return;
    if (e.key === "ArrowLeft") $<HTMLButtonElement>("prev").click();
    if (e.key === "ArrowRight") $<HTMLButtonElement>("next").click();
    if (e.key === "Escape" && document.body.classList.contains("focus")) $<HTMLButtonElement>("focusBtn").click();
  });

  let editT = 0;
  $<HTMLTextAreaElement>("text").oninput = e => {
    const pg = pages[cur]; if (!pg) return;
    // Only the check view changes the page: a browser restoring form fields may report input while it is closed.
    if (!checking()) return;
    if (!editable(pg)) { render(); return; }
    // Capture the page and value immediately: render() replaces the textarea when turning pages.
    pg.manualEdits = true; touchPage(pg); taps.edited(pg, pg.changeVersion || 0);
    // New manual text is usable now; an older queued or running OCR attempt must not replace it.
    const pending = pg.status !== "done";
    if (pg.status === "wait" || pg.status === "ocr") pg.status = "done";
    pg.text = val(e); syncParas(pg);
    pg.rawText = pg.text;
    pg.paras?.forEach(pa => { pa.raw = pa.text || ""; });
    saveChange({ pages: [pg], typed: pg.owner?.drafts.type("text", pg.text, pg.id) });
    // The field already shows the text; only a page that was still being recognised looks different now.
    if (!pending) return;
    clearTimeout(editT);
    editT = window.setTimeout(() => {
      if (pages[cur] === pg) render();
    }, 250);
  };

  // ---------- Loading images ----------
  function loadImage(file: Blob, signal: AbortSignal) {
    return new Promise<{ canvas: HTMLCanvasElement }>((res, rej) => {
      if (signal.aborted) { rej(signal.reason); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      const cleanup = () => {
        URL.revokeObjectURL(url); signal.removeEventListener("abort", cancel);
        img.onload = img.onerror = null;
      };
      const cancel = () => { cleanup(); img.removeAttribute("src"); rej(signal.reason); };
      signal.addEventListener("abort", cancel, { once: true });
      img.onload = () => {
        // Downscale large phone photos for faster processing while retaining enough detail for OCR.
        const max = 2200, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        try { ctx2d(c).drawImage(img, 0, 0, c.width, c.height); res({ canvas: c }); } catch (e) { console.error(e); rej(new Error(t("imgError"))); }
        cleanup();
      };
      img.onerror = () => { cleanup(); rej(new Error(t("imgError"))); };
      img.src = url;
    });
  }

  /** Pages to be read in another language, until that is stored. */
  const restarts = new WeakMap<Page, Promise<void>>();
  const recognition = createRecognitionScheduler<Page>({
    ready: pg => !isRemoved(pg) && pg.status === "wait",
    async process(pg) {
      const version = pg.changeVersion;
      await restarts.get(pg);
      // Changed again meanwhile, here or in another tab: whatever has to be read now is queued on its own.
      if (pg.changeVersion === version) await recognise(pg);
    },
    released: pg => {
      // No attempt remains in the scheduler. An open book or Undo may still own it.
      if (!pages.includes(pg) && pg !== undoable?.pg) releasePageImages(pg);
    },
    failed: e => console.error(e),
  });
  /** `language`: a new book's language, still to be checked beside its first photo (#266). */
  type PhotoInput = { source: Blob | HTMLCanvasElement; start: Frame | null; language?: FirstPhotoLanguage };
  type PreparedPhoto = { canvas: HTMLCanvasElement; start: Frame | null; language?: FirstPhotoLanguage };
  type PhotoAcceptance = (photo: HTMLCanvasElement, crop: CropResult, position: { index: number; total: number }) => Promise<void>;
  let photoNavigation = 0;
  const photoBatches = new PhotoBatches({
    load: async ({ source, start, language }: PhotoInput, signal: AbortSignal): Promise<PreparedPhoto> => ({
      canvas: source instanceof HTMLCanvasElement ? source : (await loadImage(source, signal)).canvas, start, language,
    }),
    crop: ({ canvas, start, language }: PreparedPhoto, { index, total }: { index: number; total: number }, signal: AbortSignal) =>
      cropFlow(canvas, start, total > 1 ? t("cropOf", { a: index + 1, b: total }) : "", signal, language),
    // The acceptance callback captures the originating book. It starts its writes synchronously;
    // the book's session then owns them even when this batch's remaining preparation is cancelled.
    accept: (accept: PhotoAcceptance, { canvas }: PreparedPhoto, crop: CropResult, position) => accept(canvas, crop, position),
    error: (e: unknown) => toast(e instanceof Error ? e.message : String(e)),
  });
  function preparePhotos(accept: PhotoAcceptance, inputs: PhotoInput[]) {
    photoNavigation = nav.current();
    return photoBatches.start(accept, inputs).finally(() => { returnCheck.free(); });
  }
  // Page photo actions in the workshop: add photos at the end, insert them before or after the selected page,
  // or replace its photo. Each first asks where the photo comes from: the camera or saved photos (#270).
  // The chooser may stay open while the user moves on, so remember the page by its ID rather than the object,
  // and the navigation step: after any navigation, even one still loading another book, the photo is ignored.
  type PhotoAction = Placement | "replace";
  type PhotoRequest = { bookId: string; pageId: string | null; action: PhotoAction; navigation: number };
  /** What the open chooser is for, and the photo dialog as it was opened last. */
  let photoRequest: PhotoRequest | null = null, askedRequest: PhotoRequest | null = null;
  const photoDialog = $<HTMLDialogElement>("pagePhotoDialog"), photoButtons = [$<HTMLButtonElement>("takePagePhotoBtn"), $<HTMLButtonElement>("choosePagePhotoBtn")];
  const pagePhotoFile = $in("pagePhotoFile"), pageCameraFile = $in("pageCameraFile");
  const photoTitles: Record<PhotoAction, string> = { end: "addPages", before: "insertBefore", after: "insertAfter", replace: "replacePhoto" };
  for (const [id, action] of [["insertBeforeBtn", "before"], ["insertAfterBtn", "after"], ["replacePhotoBtn", "replace"]] as const) {
    $(id).onclick = () => {
      const pageId = pages[cur]?.id;
      if (!book || book.demo || !pageId) return;
      askPagePhoto({ bookId: book.id, pageId, action, navigation: nav.current() });
    };
  }
  const addPagesAtEnd = () => { if (book) askPagePhoto({ bookId: book.id, pageId: null, action: "end", navigation: nav.current() }); };
  /** Whether this photo can still be stored is asked before it is taken or chosen. */
  async function askPagePhoto(request: PhotoRequest) {
    // Without a camera choice, adding or inserting pages opens the saved photos directly (#270).
    if (camera || request.action === "replace") { openPhotoDialog(request); checkPhotoDialog(); return; }
    const wanted = newRequest(request.pageId !== null);
    if (session && !await askVersion(session, wanted)) return;
    // After waiting too long, a browser opens the photos only for another tap.
    if (navigator.userActivation?.isActive === false) openPhotoDialog(request); else choosePagePhoto(pagePhotoFile, request);
  }
  /** Whether an answer still counts for the photo dialog as it was opened last. */
  let photosWanted = () => false;
  /** The buttons of the open photo dialog wait for the answer: a photo taken in vain would be lost. */
  async function checkPhotoDialog() {
    const wanted = photosWanted, focused = document.activeElement as HTMLElement | null;
    if (!session || !wanted() || photoButtons[0].disabled) return;   // Disabled, they wait already.
    for (const b of photoButtons) b.disabled = true;
    if (!await askVersion(session, wanted)) return;
    for (const b of photoButtons) b.disabled = false;
    if (!photoDialog.contains(document.activeElement)) focused?.focus();   // A disabled button loses it.
  }
  function openPhotoDialog(request: PhotoRequest) {
    const title = $("pagePhotoTitle"), choose = $("choosePagePhotoBtn").querySelector<HTMLElement>("[data-t]")!;
    title.dataset.t = photoTitles[request.action]; title.textContent = t(title.dataset.t);
    choose.dataset.t = request.action === "replace" ? "chooseSavedOne" : "chooseSaved"; choose.textContent = t(choose.dataset.t);
    $("replacePhotoHint").hidden = request.action !== "replace";
    $("takePagePhotoBtn").hidden = !camera;
    for (const b of photoButtons) b.disabled = false;
    askedRequest = request; photoDialog.showModal(); photosWanted = newRequest(false, photoDialog);
  }
  function choosePagePhoto(input: HTMLInputElement, request = askedRequest) {
    askedRequest = null; photoDialog.close();
    if (!request || !nav.isCurrent(request.navigation) || book?.id !== request.bookId) return;
    photoRequest = request;
    // The camera takes one photo; saved photos can be several, except for a replacement.
    input.value = ""; if (input === pagePhotoFile) input.multiple = request.action !== "replace";
    input.click();
  }
  $("takePagePhotoBtn").onclick = () => choosePagePhoto(pageCameraFile);
  $("choosePagePhotoBtn").onclick = () => choosePagePhoto(pagePhotoFile);
  for (const input of [pagePhotoFile, pageCameraFile]) {
    input.oncancel = () => { photoRequest = null; returnCheck.free(); };
    input.onchange = () => {
      const request = photoRequest; photoRequest = null;
      const files = [...(input.files || [])]; input.value = "";
      if (!request || !nav.isCurrent(request.navigation) || book?.id !== request.bookId) return;
      if (request.action === "end") { addFiles(files); return; }
      const target = pages.find(pg => pg.id === request.pageId);
      if (!target) return;
      if (request.action !== "replace") addFiles(files, target, request.action);
      else if (files[0]) replacePhoto(target, files[0]);
    };
    input.addEventListener("change", () => { returnCheck.free(); });   // Without a photo to take in, nothing else tells.
  }

  /** Counts what the adult does in the app, by tap, swipe, key or typing. Answering the crop screen is part of adding photos. */
  let adultSteps = 0;
  for (const type of ["click", "input"]) document.addEventListener(type, e => { if (!$("crop").contains(e.target as Node)) adultSteps++; }, true);
  /** Add photos as new pages: at the end, or before or after a page. A batch stays together and in order. */
  async function addFiles(files: FileList | File[] | null, target: Page | null = null, placement: Placement = "end") {
    const list = [...(files || [])].filter(f => f.type.startsWith("image/"));
    if (!list.length || !book || isDeleting(book.id)) return;
    const owner = book;
    // A new book's language is checked beside its first photo; until a photo is accepted, the choice
    // for new books stays as it was (#266). Photos added to a saved book are read in its language,
    // also when inserted beside a page in another language.
    const language = !pages.length ? firstPhotoLanguage(S.lang as Language) : undefined;
    const origin = workshopScreen;
    show(nav.go({ to: "workshop", bookId: owner.id, pageId: pages[cur]?.id }));
    const added: Page[] = [];
    // A broken last photo can take its time: checking then opens only if the adult has done nothing else since.
    let since = adultSteps, lastAccepted = false;
    /** Lead on from the photos into checking the new pages, or back to where the adult was if none was added (#209). */
    const leadOn = () => {
      const left = added.filter(pg => pages.includes(pg)), guide = guideOf(origin);
      if (owner.demo) return;   // The sample is never stored or checked for good.
      if (left.length) {
        cur = pages.indexOf(left[0]);
        showScreen({ kind: "check", guide: guide === "book" ? guide : new Set([...(guide ?? []), ...left]) });
      } else if (guide || origin.kind === "finish") showScreen(origin);
      else return;
      render(); window.scrollTo(0, 0); focusScreen();
    };
    const result = await preparePhotos(async (photo, { canvas, corners }, { index, total }) => {
      let lang = bookLanguage(owner, pages, S.lang);
      const first = !!language?.asking;
      if (language) {
        lang = language.accept();
        if (first) owner.lang = lang;
        if (first && lang !== S.lang) { S.lang = lang; applySettings(); }   // The next new book starts in it.
      }
      // A stored book's page gets its ID right away: page actions refer to pages by ID.
      const pg: Page = { id: session ? uid() : undefined, owner: session ?? undefined, photo, corners, img: null, canvas, lang, text: "", ...restarted(uid()) };
      // Pages may have been deleted or moved since the last photo: place it by the pages themselves.
      const at = insertIndex(pages, added, target, placement);
      pages.splice(at, 0, pg); added.push(pg); recognition.enqueue(pg);
      cur = selectedIndex(pages, added[0], cur); since = adultSteps;
      // Capture the accepted page and book record before drawing, which may fail, and before yielding to navigation.
      const saving = saveChange({ pages: [pg], list: true, lang: first });
      savePlace();
      const stored = saving.finally(() => { recognition.run(); });
      showPicture(pg);
      // Checking opens with the last crop, not after its save: until then the adult could have gone elsewhere.
      lastAccepted = index === total - 1;
      if (lastAccepted && !owner.demo) leadOn(); else render();
      await stored;
    }, list.map(source => ({ source, start: null, language })));
    if (result.status === "cancelled") return;
    // A new book whose photos were all cancelled is not kept: back to where the adult started (#205).
    if (!pages.length) { goHome(); return; }
    // The last photo was skipped or broken; after an accepted one, checking is open already.
    if (!lastAccepted && since === adultSteps) leadOn();
  }

  /** Give a page a new photo: same page, position and link; its text is recognised again. */
  async function replacePhoto(pg: Page, file: File) {
    await preparePhotos(async (photo, crop) => {
      if (pages.includes(pg)) restartPage(pg, crop, { photo, photoBlob: null, text: "", rawText: "" });
    }, [{ source: file, start: null }]);
  }


  // ---------- E-book (EPUB) ----------
  const blobBytes = async (b: Blob | null | undefined) => (b ? new Uint8Array(await b.arrayBuffer()) : null);
  const urlBytes = async (u: string | null | undefined) => (u ? new Uint8Array(await (await fetch(u)).arrayBuffer()) : null);
  const EXPORT_W = 1000;

  // Embed export fonts: OpenDyslexic is already in the page; download Google Fonts.
  async function exportFonts(family = (S.font.match(/"([^"]+)"/) || [])[1]): Promise<EpubFont[]> {
    if (!family) return [];
    const fonts: EpubFont[] = [];
    try {
      if (family === "OpenDyslexic") {
        const css = [...document.querySelectorAll("style")].map(x => x.textContent || "").join("\n");
        for (const m of css.matchAll(/font-family: "OpenDyslexic"; font-weight: (\d+); src: url\((data:font\/woff2;base64,[^)]+)\)/g)) {
          const data = await urlBytes(m[2]);
          if (data) fonts.push({ family, weight: Number(m[1]), file: `opendyslexic-${m[1]}.woff2`, data, type: "font/woff2" });
        }
      } else {
        const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;700&display=swap`)).text();
        let i = 0;
        for (const block of css.split("@font-face").slice(1)) {
          if (!/U\+0000-00FF/.test(block)) continue;   // Latin characters only, including æ ø å ä ö ü ß.
          const url = (block.match(/url\((https:[^)]+\.woff2)\)/) || [])[1];
          const weight = Number((block.match(/font-weight: (\d+)/) || [])[1] || 400);
          if (!url) continue;
          const data = await urlBytes(url);
          if (data) fonts.push({ family, weight, file: `font${i++}.woff2`, data, type: "font/woff2" });
        }
      }
    } catch (e) { console.warn("Font not embedded", e); }
    return fonts;
  }

  function exportCss(): string {
    const [c0, c1] = S.colors.split(",");
    const colors = S.mode === "farbe" || S.mode === "beides" || S.mode === "morf";
    const arcs = S.mode === "boegen" || S.mode === "beides";
    return `@page { margin: 0; }
html, body { margin: 0; padding: 0; }
.page { position: relative; overflow: hidden; background: ${S.bg}; color: #1d1d1f; font-family: ${S.font}; }
.bg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.tbox { position: absolute; overflow: hidden; line-height: ${boxLineHeight(S.lh)}; letter-spacing: ${S.ls}em; word-spacing: ${wordSpacing(S.ls, WORD_BASE_BOX)}em; }
.tbox p, .flow p { margin: 0 0 .35em; }
.busy { border-radius: 12px; padding: 0 .3em; }
.flow { position: absolute; left: 70px; right: 70px; top: 70px; line-height: ${S.lh}; letter-spacing: ${S.ls}em; word-spacing: ${wordSpacing(S.ls, WORD_BASE_FLOW)}em; }
.flow p { margin-bottom: .8em; }
.w { white-space: nowrap; }
.w.b { font-weight: 700; }
${colors ? `.s0 { color: ${c0}; } .s1 { color: ${c1}; }` : ""}
${S.mode === "morf" ? ".w .s.suf { color: #7c8190; }" : ""}
${arcs ? `.s { position: relative; display: inline-block; padding-bottom: .12em; }
.s::after { content: ""; position: absolute; left: 6%; right: 6%; bottom: -.02em; height: .28em; border: .07em solid ${colors ? c0 : "#555"}; border-top: 0; border-radius: 0 0 50% 50% / 0 0 100% 100%; }
${colors ? `.s1::after { border-color: ${c1}; }` : ""}` : ""}
.w.plain .s { color: inherit; } .w.plain .s::after { content: none; }`;
  }

  /** The pages as they are now: an export takes a while, and its parts must not come from two versions. */
  const pagesNow = (): Page[] => pages.map(pg => ({ ...pg, paras: structuredClone(pg.paras) }));
  /** The book was left or replaced meanwhile, and the addresses of its pictures with it: what was laid out can lack them. */
  const stillOpen = (owner: Book) => { if (book !== owner) toast(t("exportStopped"), 6000); return book === owner; };
  // Lay out pages offscreen at a fixed size for EPUB and PDF.
  async function exportPages(host: HTMLDivElement, sourcePages: readonly Page[]): Promise<EpubPage[]> {
    const ser = new XMLSerializer();
    const out: EpubPage[] = [];
    for (const pg of sourcePages) {
      const { ps } = buildText(pg.text, pg.lang, false);
      host.innerHTML = "";
      if (pg.clean && pg.paras && pg.paras.length && pg.workW && pg.workH) {
        const pv = buildPageView(pg, ps);
        pv.style.aspectRatio = String(pg.workW / pg.workH);   // The picture may be gone: its page was read again meanwhile.
        host.append(pv);
        const img = pv.querySelector("img")!;
        try { await img.decode(); } catch { /* Image unavailable: still lay out the text boxes. */ }
        fitBoxes(host);
        // E-book readers may not support CSS variables: write each box's spacing out.
        pv.querySelectorAll<HTMLElement>(".tbox").forEach(b => {
          const cs = getComputedStyle(b);
          Object.assign(b.style, { letterSpacing: cs.letterSpacing, lineHeight: cs.lineHeight, wordSpacing: cs.wordSpacing });
          for (const v of ["--ls", "--lh-box", "--ws-box"]) b.style.removeProperty(v);
        });
        img.remove();
        const boxes = [...pv.querySelectorAll<HTMLElement>(".tbox")].map(b => { b.removeAttribute("data-lh"); return ser.serializeToString(b); });
        out.push({ width: EXPORT_W, height: Math.round(EXPORT_W * pg.workH / pg.workW), image: (await blobBytes(pg.cleanBlob)) || (await urlBytes(pg.clean)), bodyHtml: boxes.join("\n") });
      } else {
        // Text-only page: maximize font size without overflowing the page.
        const height = Math.round(EXPORT_W * 1.414);
        const flow = document.createElement("div"); flow.className = "flow";
        Object.assign(flow.style, { position: "absolute", left: "70px", right: "70px", top: "70px" });
        ps.forEach(p => flow.append(p));
        host.append(flow);
        let lo = 16, hi = 90;
        for (let k = 0; k < 10; k++) { const mid = (lo + hi) / 2; flow.style.fontSize = mid + "px"; if (flow.scrollHeight <= height - 140) lo = mid; else hi = mid; }
        flow.style.fontSize = lo + "px";
        flow.removeAttribute("style"); flow.setAttribute("style", `font-size:${lo.toFixed(1)}px`);
        out.push({ width: EXPORT_W, height, image: null, bodyHtml: ser.serializeToString(flow) });
      }
    }
    return out;
  }

  async function exportBook() {
    if (!book || book.demo) return;
    if (pages.some(p => p.status !== "done")) { toast(t("notReady")); return; }
    const owner = book, title = owner.title || t("untitled"), sourcePages = pagesNow(), lang = bookLanguage(owner, sourcePages, S.lang);
    /** The picture as the device has it. Without one that the page has, the file would be no backup. */
    const pictureBytes = async (picture: Blob | HTMLCanvasElement | null | undefined, field: string) => {
      const file = picture ? await sessions.file(picture, field) : null;
      if (picture && !file) throw new Error(`No file of ${field}`);
      return blobBytes(file);
    };
    toast(t("exporting"), 60000);
    const host = document.createElement("div");
    host.className = $("reader").className.replace(/\b(comparing|moving)\b/g, "") + " pagemode exporthost";
    Object.assign(host.style, { position: "fixed", left: "-20000px", top: "0", width: EXPORT_W + "px", fontSize: "32px" });
    document.body.append(host);
    try {
      const epPages = await exportPages(host, sourcePages);
      const data: DataPage[] = [];
      for (const pg of sourcePages) {
        data.push({
          lang: pg.lang, text: pg.text, rawText: pg.rawText, paras: pg.paras, workW: pg.workW, workH: pg.workH, corners: pg.corners, question: pg.question || "", phraseCues: pg.phraseCues, ocrRegions: pg.ocrRegions, checked: pg.checked,
          input: await pictureBytes(pg.inputBlob || pg.canvas, "inputBlob"), photo: await pictureBytes(pg.photoBlob || pg.photo, "photoBlob"),
          clean: (await blobBytes(pg.cleanBlob)) || (await urlBytes(pg.clean)),
        });
      }
      const bytes = buildEpub({ id: owner.id, title, lang, css: exportCss(), fonts: await exportFonts(), pages: epPages, data: { title, pages: data }, pageLabel: t("page") });
      if (!stillOpen(owner)) return;
      const name = (title.replace(/[\\/:*?"<>|]+/g, "").trim() || "laesehjaelper") + ".epub";
      const blob = new Blob([bytes as BlobPart], { type: "application/epub+zip" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast(t("exported", { name }), 4000);
    } catch (e) {
      console.error(e); toast(t("exportFailed"), 6000);
    } finally { host.remove(); }
  }
  $<HTMLButtonElement>("exportBtn").onclick = () => { exportBook(); };

  let pdfBusy = false;
  $<HTMLButtonElement>("pdfBtn").onclick = async () => {
    if (pdfBusy || !book || book.demo) return;
    if (!pages.length || pages.some(p => p.status !== "done")) { toast(t("notReady")); return; }
    const owner = book, title = book.title || t("untitled");
    const snapshot = pagesNow();
    const button = $<HTMLButtonElement>("pdfBtn"), host = document.createElement("div");
    const faces: FontFace[] = [];
    pdfBusy = button.disabled = true; toast(t("pdfExporting"), 60000);
    host.className = $("reader").className.replace(/\b(comparing|moving)\b/g, "") + " pagemode exporthost";
    Object.assign(host.style, { position: "fixed", left: "-20000px", top: "0", width: EXPORT_W + "px", fontSize: "32px", fontFamily: '"Laesehjaelper PDF"' });
    document.body.append(host);
    try {
      let fonts = await exportFonts();
      if (!window.LaesePdf) await loadScript("pdf.js");
      const fallback = !fonts.length;
      if (fallback) fonts = await exportFonts("OpenDyslexic");
      // Measure with exactly the font bytes embedded in the PDF, including when offline.
      for (const font of fonts) {
        const face = new FontFace("Laesehjaelper PDF", font.data.slice().buffer, { weight: String(font.weight) });
        await face.load(); document.fonts.add(face); faces.push(face);
      }
      const laidOut = await exportPages(host, snapshot), measured: PdfPage[] = [];
      for (const pg of laidOut) {
        host.style.height = pg.height + "px"; host.innerHTML = pg.bodyHtml;
        // EPUB's stylesheet supplies the text-only margins; restore them before PDF measurement.
        const flow = host.querySelector<HTMLElement>(".flow");
        if (flow) Object.assign(flow.style, { position: "absolute", left: "70px", right: "70px", top: "70px" });
        measured.push(measurePdfPage(host, pg));
      }
      const bytes = await window.LaesePdf!.buildPdf(title, measured, fonts);
      if (!stillOpen(owner)) return;
      const name = (title.replace(/[\\/:*?"<>|]+/g, "").trim() || "laesehjaelper") + ".pdf";
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a"); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast(t(fallback ? "pdfFallback" : "pdfSaved", { name }), fallback ? 7000 : 4000);
    } catch (e) { console.error(e); toast(t("pdfFailed")); }
    finally { host.remove(); faces.forEach(face => document.fonts.delete(face)); pdfBusy = button.disabled = false; }
  };

  async function importBook(epub: File) {
    const ticket = nav.current();
    toast(t("importing"), 60000);
    try {
      const d = readEpub(new Uint8Array(await epub.arrayBuffer()));
      if (!d || !d.pages.length) { toast(t("importFail")); return; }
      const owner = sessions.create(uid()), file = (bytes: Uint8Array | null | undefined) => (bytes ? new Blob([bytes as BlobPart], { type: "image/jpeg" }) : null);
      const imported = new Map(d.pages.map(p => [uid(), pageChange({
        lang: p.lang, status: "done", text: p.text, rawText: p.rawText, paras: p.paras, workW: p.workW, workH: p.workH, corners: p.corners,
        question: p.question, phraseCues: p.phraseCues, ocrRegions: p.ocrRegions, checked: p.checked,
        inputBlob: file(p.input), photoBlob: file(p.photo), cleanBlob: file(p.clean),
      })]));
      const list = [...imported.keys()], first = file(d.pages[0].input);
      const cover = first && await blobToCanvas(first).then(thumbnail, () => null), covers = new Map(cover ? [[list[0], cover]] : []);
      await answerOf(owner, owner.save(action({ list, pages: imported, covers, details: new Map([["title", { value: d.title }], ["created", { value: Date.now() }]]) })));
      toast(d.title || t("untitled"), 2000);
      // The adult may have gone elsewhere meanwhile, and stays there: the book is on the shelf.
      if (nav.isCurrent(ticket)) show(nav.go({ to: "book", bookId: owner.bookId }));
    } catch (e) {
      console.error(e); toast(t("importFail"));
    }
  }
  $("importBtn").onclick = () => $("importFile").click();
  $<HTMLInputElement>("importFile").onchange = e => { const inp = e.target as HTMLInputElement; if (inp.files?.[0]) importBook(inp.files[0]); inp.value = ""; };

  // ---------- Cropping pages ----------
  // Load OpenCV (about 13 MB) for the first photo, then cache it in the browser.
  let cvP: Promise<CV> | null = null;
  function getCv(): Promise<CV> {
    if (!cvP) cvP = loadScript("opencv.js").then(async () => {
      let cv: CV = window.cv;
      if (cv instanceof Promise) cv = await cv;
      else if (!cv.Mat) await new Promise<void>(r => { cv.onRuntimeInitialized = r; });
      return cv;
    });
    cvP.catch(() => { cvP = null; });
    return cvP;
  }

  // Dialog: show corners from automatic detection or the image border, allow adjustments, then dewarp.
  type CropResult = { canvas: HTMLCanvasElement; corners: Frame | null };
  // Dialog: show the detected frame or image border, allow adjustments, then dewarp.
  // Four corners plus one point per edge: edge points follow curved pages,
  // for example near the book gutter.
  /** Let the adult frame the page. Resolves with the crop, or null when the photo was cancelled (or skipped, in a batch). */
  const LANGUAGE_NAMES: Record<Language, string> = { da: "langDa", de: "langDe", en: "langEn" };
  async function cropFlow(photo: HTMLCanvasElement, start: Frame | null, counter: string, signal: AbortSignal, language?: FirstPhotoLanguage): Promise<CropResult | null> {
    if (signal.aborted) return null;
    const W = photo.width, H = photo.height;
    const full = frameFromCorners([[0, 0], [W, 0], [W, H], [0, H]]);
    const init = start || full;
    // Point order: four corners, then four edge midpoints (top, right, bottom, left).
    let pts: Point[] = [...init.corners, ...init.mids].map((p): Point => [p[0], p[1]]);
    // Edge midpoints follow the corners until moved manually.
    const midMoved = [false, false, false, false];
    let adjusted = false;
    const keepCurves = (frame: Frame) => frame.mids.forEach((m, i) => {
      const a = frame.corners[i], b = frame.corners[(i + 1) % 4];
      midMoved[i] = Math.hypot(m[0] - (a[0] + b[0]) / 2, m[1] - (a[1] + b[1]) / 2) > 2;
    });
    if (start) keepCurves(start);
    const followMids = () => {
      for (let i = 0; i < 4; i++) if (!midMoved[i]) {
        const a = pts[i], b = pts[(i + 1) % 4];
        pts[4 + i] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      }
    };
    const dlg = $("crop"), stage = $("cropStage"), cnv = $<HTMLCanvasElement>("cropCanvas");
    dlg.hidden = false;
    // Limit height to the visible screen. Embedded views may grow with their content,
    // which would otherwise make the dialog taller than the screen and hide its buttons.
    // Fit again when the screen changes, for example when the tablet is turned.
    const fitDialog = () => {
      const visibleH = Math.min(window.innerHeight, window.visualViewport?.height || Infinity, screen.availHeight || Infinity);
      dlg.style.height = visibleH + "px";
      dlg.style.top = (window.innerHeight > visibleH * 1.15 ? window.scrollY : 0) + "px";
    };
    fitDialog();
    window.addEventListener("resize", fitDialog);
    window.visualViewport?.addEventListener("resize", fitDialog);
    const msg = (k: string) => { $("cropMsg").textContent = (counter ? counter + " · " : "") + t(k); };
    msg("cropLoading");
    let scale = 1, ox = 0, oy = 0;
    const handles = pts.map((_, i) => { const h = document.createElement("div"); h.className = i < 4 ? "h" : "h mid"; stage.append(h); return h; });
    function layout() {
      const sw = stage.clientWidth, sh = stage.clientHeight;
      scale = Math.min(sw / W, sh / H);
      const dw = W * scale, dh = H * scale; ox = (sw - dw) / 2; oy = (sh - dh) / 2;
      cnv.width = Math.round(dw * devicePixelRatio); cnv.height = Math.round(dh * devicePixelRatio);
      Object.assign(cnv.style, { left: ox + "px", top: oy + "px", width: dw + "px", height: dh + "px" });
      ctx2d(cnv).drawImage(photo, 0, 0, cnv.width, cnv.height);
      draw();
    }
    const sc = (p: Point) => `${(ox + p[0] * scale).toFixed(1)},${(oy + p[1] * scale).toFixed(1)}`;
    function draw() {
      pts.forEach(([x, y], i) => { handles[i].style.left = ox + x * scale + "px"; handles[i].style.top = oy + y * scale + "px"; });
      // Draw curved edges through the midpoints using the same curve as dewarping.
      let d = `M${sc(pts[0])}`;
      for (let i = 0; i < 4; i++) {
        const a = pts[i], b = pts[(i + 1) % 4], m = pts[4 + i];
        const c: Point = [2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2];
        d += ` Q${sc(c)} ${sc(b)}`;
      }
      $("cropPoly").setAttribute("d", d + " Z");
    }
    handles.forEach((h, i) => {
      h.onpointerdown = (e) => {
        h.setPointerCapture(e.pointerId);
        const r = stage.getBoundingClientRect();
        h.onpointermove = (ev: PointerEvent) => {
          // A late-loading detector must not replace a frame the user dragged; a resting finger is no drag.
          if (!adjusted && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
          adjusted = true;
          pts[i] = [Math.min(W, Math.max(0, (ev.clientX - r.left - ox) / scale)), Math.min(H, Math.max(0, (ev.clientY - r.top - oy) / scale))];
          if (i >= 4) midMoved[i - 4] = true; else followMids();
          session.adjust({ corners: pts.slice(0, 4) as Corners, mids: pts.slice(4, 8) as Corners });
          draw();
        };
        h.onpointerup = () => { h.onpointermove = null; };
      };
    });
    const ro = new ResizeObserver(layout); ro.observe(stage);
    layout();

    // The session owns decisions and pending detection; this adapter owns drawing and DOM resources.
    const okBtn = $<HTMLButtonElement>("cropOk"), wholeBtn = $<HTMLButtonElement>("cropWhole"), cancelBtn = $<HTMLButtonElement>("cropCancel");
    const langBtn = $<HTMLButtonElement>("cropLangBtn"), langChoice = $("cropLangChoice");
    const langOptions = [...langChoice.querySelectorAll<HTMLButtonElement>("button")];
    const buttons = [okBtn, wholeBtn, cancelBtn, langBtn, ...langOptions];
    // A batch (with a counter) skips this photo and goes on; a single photo is cancelled.
    cancelBtn.textContent = t(counter ? "cropSkip" : "cropCancel");
    okBtn.onclick = () => session.use();
    wholeBtn.onclick = () => session.whole();
    cancelBtn.onclick = () => session.cancel();
    // A new book's language, until its first photo is accepted (#266): shown in words, changed in place.
    $("cropLang").hidden = !language?.asking;
    const showLanguage = (open: boolean) => {
      if (!language) return;
      const name = $("cropLangName");
      name.dataset.t = LANGUAGE_NAMES[language.language]; name.textContent = t(name.dataset.t);
      langChoice.hidden = !open; langBtn.setAttribute("aria-expanded", String(open));
      for (const b of langOptions) b.setAttribute("aria-pressed", String(b.dataset.v === language.language));
    };
    showLanguage(false);
    const choosing = () => langBtn.getAttribute("aria-expanded") === "true";
    langBtn.onclick = () => showLanguage(!choosing());
    for (const b of langOptions) b.onclick = () => {
      const next = LANGUAGES.find(l => l === b.dataset.v);
      if (next) language?.choose(next);
      showLanguage(false); langBtn.focus();
    };
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault(); e.stopPropagation();
      // Escape first closes an open language choice, then leaves the photo.
      if (choosing()) { showLanguage(false); langBtn.focus(); return; }
      session.cancel();
    }
    document.addEventListener("keydown", onKey, true);
    const session = createCropSession(full, start, signal, {
      ready: getCv(),
      detect: cv => Lib.detectFrame(cv, photo),
      preview: found => {
        if (found) { pts = [...found.corners, ...found.mids]; keepCurves(found); draw(); }
        msg(found ? "cropFound" : "cropNone");
      },
      waiting: step => {
        for (const b of buttons) b.disabled = true;
        if (step === "straighten") msg("cropStraightening");
      },
      make: (frame, cv): CropResult => frame && cv
        ? { canvas: Lib.warpPage(cv, photo, frame), corners: frame }
        : { canvas: photo, corners: null },
      close: () => {
        ro.disconnect(); handles.forEach(h => h.remove()); dlg.hidden = true;
        $("cropLang").hidden = true; langChoice.hidden = true; langBtn.setAttribute("aria-expanded", "false");
        window.removeEventListener("resize", fitDialog);
        window.visualViewport?.removeEventListener("resize", fitDialog);
        document.removeEventListener("keydown", onKey, true);
        for (const b of buttons) { b.onclick = null; b.disabled = false; }
      },
      error: error => console.error(error),
    });
    return session.result;
  }

  /** A page has a new picture (cropped again or replaced): show it and recognise its text again. */
  function restartPage(pg: Page, { canvas, corners }: CropResult, change: Partial<Page> = {}) {
    touchPage(pg);
    releasePageImages(pg);
    Object.assign(pg, { canvas, corners, ocrRegions: undefined, img: null, ...restarted(uid()), paras: null, clean: null, inputBlob: null, cleanBlob: null, resetPlaces: undefined }, change);
    // Stored and read before it is shown, which may fail.
    saveChange({ pages: [pg], picture: true });
    recognition.enqueue(pg); recognition.run();
    showPicture(pg); render();
  }

  $("recropBtn").onclick = $("checkCrop").onclick = () => whenCurrent(() => {
    const pg = pages[cur];
    if (!pg || !(pg.photo || pg.photoBlob)) return;
    preparePhotos(async (photo, crop) => {
      if (pages.includes(pg)) restartPage(pg, crop, { photo });
    }, [{ source: pg.photo || pg.photoBlob!, start: toFrame(pg.corners) }]);
  });

  // Recognize the current page again, for example after an app update improves OCR.
  // This discards manual text corrections on this page.
  $<HTMLButtonElement>("reocrBtn").onclick = () => {
    const pg = pages[cur];
    if (!pg || !(pg.canvas || pg.inputBlob) || pg.status === "wait" || pg.status === "ocr") return;
    restartOcr(pg);
  };
  function restartOcr(pg: Page) {
    touchPage(pg);
    // What was read of this photo before stays until there is something in its place.
    Object.assign(pg, { ...restarted(uid()), resetPlaces: true });
    saveChange({ pages: [pg] });
    recognition.enqueue(pg); recognition.run(); render();
  }

  async function reprocessBook(include: boolean, detect: boolean) {
    const owner = session;
    if (!owner) return;
    // The pages as they are now, when the adult starts it: what they change from here on is newer than what is read.
    const selected = planRecognition(batchCandidates(), include).pages.map(({ pg }) => {
      const { checked } = pg, same = recognitionGuard(pg, () => !isRemoved(pg));
      // `same`: nothing of the page has changed since. Only a page that is still in the open book is replaced.
      return { pg, same, number: pages.indexOf(pg) + 1, current: () => session === owner && pages.includes(pg) && pg.checked === checked && same() };
    });
    const finished = owner.begin();   // Nothing of it is stored before a page is done, but it is lost with the tab.
    try {
      await askVersion(owner, () => !bookRecognition.cancelled);   // It would read page after page in vain.
      if (session === owner && !isDeleting(owner.bookId)) await readPages(owner, selected, detect);   // Cancelled, it reads none and says so.
    } finally { finished(); }
  }
  /** A page of the book to be read again. `same`: nothing of it has changed since. `current`: and it is still in the open book. */
  interface RecognitionJob { pg: Page; number: number; same: () => boolean; current: () => boolean }
  async function readPages(owner: Session, selected: RecognitionJob[], detect: boolean) {
    await runRecognitionBatch(selected, {
      cancelled: () => { if (session !== owner) bookRecognition.cancelled = true; return bookRecognition.cancelled; },
      progress: state => bookRecognition.progress(state),
      process: async job => {
        let fallback = false;
        const outcome = await recognition.exclusive(async (): Promise<RecognitionOutcome> => {
          const pg = job.pg;
          const valid = job.current;
          if (!valid()) return "changed";
          // The draft owns no display URLs. The usable page remains untouched until replacement succeeds.
          const draft: Page = { ...pg, batchDraft: true, leftOver: undefined, paras: null, clean: null, cleanBlob: null, img: null, phraseCues: undefined };
          let replaceInput = false;
          if (detect) {
            fallback = true;
            try {
              const photo = draft.photo || await blobToCanvas(draft.photoBlob!);
              const cv = await getCv();
              const frame = Lib.detectFrame(cv, photo);
              if (frame) {
                const canvas = Lib.warpPage(cv, photo, frame);
                Object.assign(draft, { canvas, corners: frame, inputBlob: null, ocrRegions: undefined });
                replaceInput = true; fallback = false;
              }
            } catch { /* Keep the existing crop when detection or straightening is unavailable. */ }
          }
          if (!draft.canvas && !draft.inputBlob) {
            const photo = draft.photo || await blobToCanvas(draft.photoBlob!);
            draft.canvas = draft.corners ? Lib.warpPage(await getCv(), photo, toFrame(draft.corners)!) : photo;
            replaceInput = true;
          }
          if (replaceInput) {
            draft.inputBlob = await canvasBlob(draft.canvas!);
            if (!draft.inputBlob) return "failed";
          }
          if (!valid()) return "changed";
          await recognise(draft, valid);
          if (!valid()) return "changed";
          if (draft.status !== "done") return "failed";
          const replacement: Partial<Page> = { text: draft.text, rawText: draft.rawText, paras: draft.paras, workW: draft.workW, workH: draft.workH, clean: draft.clean, cleanBlob: draft.cleanBlob, manualEdits: draft.manualEdits, phraseCues: undefined, status: "done", checked: undefined, recognition: uid(), error: undefined };
          if (replaceInput) Object.assign(replacement, { canvas: draft.canvas, corners: draft.corners, inputBlob: draft.inputBlob, ocrRegions: draft.ocrRegions });
          // It counts only once it is stored. Without its photo or crop as a file, it is not: the device keeps what it has.
          replacing = pg;
          const answer = await answerOf(owner, owner.commit(pg.id!, pageChange({ ...pg, ...replacement }), valid)).finally(() => { replacing = null; });
          if (answer === "unsaved") return "failed";
          if (answer !== "saved") return "changed";
          // The page may have been deleted meanwhile: Undo then brings back what is stored.
          const shown = pageOf(owner.bookId, pg.id!);
          if (shown !== pg || !job.same()) { if (shown) { shown.checked = undefined; renderThumbStatus(shown); } return "done"; }
          releaseImage(pg.clean);
          if (replaceInput) releaseImage(pg.img);
          Object.assign(pg, replacement); touchPage(pg); addressBackground(pg);
          if (replaceInput) showPicture(pg);
          if (pages[cur] === pg) render(); else renderThumbStatus(pg);
          return "done";
        }).catch((): RecognitionOutcome => "failed");
        bookRecognition.result(job.number, outcome, fallback);
        return outcome;
      },
    });
  }

  // ---------- Text recognition ----------
  const workers: Record<string, Promise<TessWorker>> = {}; let active: Page | null = null, pass = 0;
  const OCR_LANG: Record<string, string> = { da: "dan", de: "deu", en: "eng" };
  const loadScript = (src: string) => new Promise<void>((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error("Datei fehlt: " + src));
    document.head.append(s);
  });
  const STAGES: Record<string, string> = { "loading tesseract core": "loadingCore", "loading language traineddata": "loadingLang", "initializing api": "preparing", "recognizing text": "recognizing" };
  function showProgress(pg: Page) {
    if (pages[cur] !== pg) return;
    const bar = document.querySelector<HTMLElement>(".status .bar i"), st = document.querySelector(".status");
    if (st && st.firstChild) st.firstChild.textContent = t(pg.stage || "recognizing");
    if (bar) bar.style.width = Math.round(pg.progress * 100) + "%";
  }
  function getWorker(lang: string): Promise<TessWorker> {
    const code = OCR_LANG[lang] || "dan";
    if (!workers[code]) {
      const p = workers[code] = loadScript(`lang/${code}.js`)
        .then(() => Uint8Array.from(atob(window.TRAINEDDATA[code]), c => c.charCodeAt(0)))
        .then(bytes => Tesseract.createWorker([{ code, data: bytes }], 1, {
        workerPath: abs("worker.min.js"),
        corePath: abs("core"),
        workerBlobURL: false,
        cacheMethod: "none",
        logger: (m: { status: string; progress: number }) => {
          if (!active) return;
          if (pass === 0) active.stage = STAGES[m.status] || active.stage;
          // Checking an unlikely angle reads the first pass again: the bar waits instead of going back.
          if (m.status === "recognizing text") active.progress = Math.max(active.progress, (pass + m.progress) / PASSES);
          showProgress(active);
        },
      })).then(async w => { await w.setParameters({ preserve_interword_spaces: "1" }); return w; });
      p.catch(() => { delete workers[code]; });
    }
    return workers[code];
  }

  // The new text recognition (PP-OCR, #307), the standard where the browser can run it. The page itself fetches and checks its files; the worker
  // starts from the checked script. Only one page is read at a time (src/recognition-scheduler.ts).
  const trialFiles = createTrialFiles({
    manifest: TRIAL_FILES, base: abs("./"), name: `ppocr:${new URL("./", location.href).pathname}`, get caches() { return window.caches; },   // Some browsers refuse even to name it.
    fetch: (url, init) => fetch(url, init), wanted: () => trial.on(),
    // The files take 25 MB. Books come first: with less than ten times that left, they are fetched again when needed.
    room: async () => { const { quota = 0, usage = 0 } = await navigator.storage.estimate(); return quota - usage > 250e6; },
  });
  const trial = createTrial({
    store: () => localStorage, canRun, forget: trialFiles.forget,
    words: async () => { const list = await loadWords("da"); return w => list.has(w); },
    failed: () => whenSeen(() => failureNotice("trial", t("trialFailed"))),
    reader: createTrialReader({
      load: trialFiles.load, visible: () => !document.hidden,
      start: script => {
        const url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
        try { return new Worker(url, { type: "module" }); } finally { setTimeout(() => URL.revokeObjectURL(url), 60_000); }
      },
    }),
  });

  // A job may update only the content and source it started with (src/recognition-guard.ts).
  // Single-page work can finish after leaving its book; book jobs also keep their captured ownership rule.
  // Results are committed in one step after the last await, so a page never mixes two pictures.
  async function recognise(pg: Page, valid = () => true) {
    pg.progress = 0; pg.status = "ocr"; pg.stage = "loadingCore";
    const current = recognitionGuard(pg, () => !isRemoved(pg) && valid());
    const stale = () => !current();
    let painting = false;
    try { if (pages[cur] === pg) render(); else renderThumbStatus(pg); } catch (e) { console.error(e); }   // It is read all the same.
    const tesseract = () => {
      active = pg; pass = 0; pg.progress = 0; pg.stage = "loadingCore"; showProgress(pg);
      // While the new one is on, the older recognition is not loaded ahead, so it may be missing when it is needed offline.
      return getWorker(pg.lang).catch(e => { throw trial.on() ? new Error(t("noRecognition"), { cause: e }) : e; });
    };
    try {
      // A page left over from an earlier start may be what closed the tab then: the trial must not do so again and again.
      let w = pg.leftOver === (pg.recognition ?? "") || !trial.on() ? await tesseract() : null;
      if (stale()) return;
      const input = pg.canvas || await blobToCanvas(pg.inputBlob!);
      if (stale()) return;
      const masked = maskForOcr(input, pg.ocrRegions);
      const tried = w ? null
        : await trial.read(() => ctx2d(masked).getImageData(0, 0, masked.width, masked.height), pg.lang, (stage, share) => {
          pg.stage = stage === "loading" ? "trialLoading" : "recognizing"; pg.progress = share; showProgress(pg);
        });
      if (stale()) return;
      if (!tried) w ??= await tesseract();
      if (stale()) return;
      // rotateAuto straightens tilted photos; positions then refer to the rotated image
      // returned as imageColor.
      // Read the page several times (src/ocr-readings.ts). All readings return boxes on the same
      // straightened colour page.
      const result = tried || await takeReadings(masked, {
        read: async (image, options) => (await w!.recognize(image, options, { text: true, blocks: true })).data,
        turn: rotateLike, flatten: flattenBackground, resize: resizeCanvas, release: releaseCanvas,
        current, pass: n => { pass = n; if (n) pg.stage = "recognizing2"; },
      });
      if (!result) return;
      const { readings, angle } = result, data = readings[0];
      const work = rotateLike(input, angle);
      for (const r of readings) markBold(r, work);
      // Put back the book's syllable marks that Tesseract dropped. The trial reads them itself.
      if (!tried) { const grey = greyOf(work); for (const r of readings) restoreMarks(r, grey); }
      const paras = transferPlaces(pg.resetPlaces ? null : pg.paras, Layout.parasFromOcr(...readings));
      // OpenCV is usually loaded already for cropping; without it, text on pictures is painted over.
      const cv = paras.length ? await getCv().catch(() => null) : null;
      painting = true;
      // The trial's boxes come from the ink itself; Tesseract's can cut off the end of a line.
      const cleanCanvas = paras.length ? erasePage(work, paras, cv, !!tried) : null, cleanBlob = cleanCanvas ? await canvasBlob(cleanCanvas) : null;
      if (cleanCanvas && !cleanBlob) throw new Error("The cleaned background could not be prepared");
      painting = false;
      if (stale()) return;
      // Commit: nothing from here on waits, so the page cannot change half-way.
      // Only text the layout trusts is kept. When recognition reports text blocks but the layout keeps
      // none of them, the page has no text: the raw result is noise read from a picture, such as symbols
      // from a meadow (#216). Without any blocks to judge, the raw text is all there is.
      const trusted = paras.length > 0 || !data.blocks?.length;
      Object.assign(pg, { workW: work.width, workH: work.height, paras, rawText: trusted ? data.text || "" : "" });
      retext(pg);
      releaseImage(pg.clean);
      pg.clean = cleanCanvas && preview(cleanCanvas, 0.9);
      pg.cleanBlob = cleanBlob; pg.resetPlaces = undefined;
      if (!pg.batchDraft) addressBackground(pg);
      pg.status = "done"; pg.manualEdits = !!pg.paras?.some(pa => pa.place) || !!pg.ocrRegions?.length;
      if (!pg.batchDraft) saveResult(pg);
    } catch (e) {
      console.error(e);
      if (stale()) return;
      // Without its background, a page is not stored (#285). What was read of the same photo before is worth more than none.
      if (painting && pg.paras && (pg.cleanBlob || !pg.paras.length)) {
        pg.status = "done"; pg.resetPlaces = undefined;
        saveResult(pg);
        tellAboutPage(pg, "notReadAgain");
      } else { pg.status = "error"; pg.error = painting ? t("noBackground") : e instanceof Error ? e.message : String(e); }
    } finally {
      active = null;
    }
    if (pages[cur] === pg) render(); else renderThumbStatus(pg);
  }

  // ---------- Reading aloud ----------
  const synth = window.speechSynthesis;
  const SPEECH: Record<string, string> = { da: "da-DK", de: "de-DE", en: "en-GB" };
  function pickVoice(lang: string): SpeechSynthesisVoice | null {
    if (!synth) return null;
    const vs = synth.getVoices().filter(v => v.lang && v.lang.toLowerCase().replace("_", "-").startsWith(lang));
    return vs.find(v => /google|premium|enhanced|natural/i.test(v.name)) || vs[0] || null;
  }
  if (synth) synth.getVoices();

  function speak(text: string, onBoundary: ((ev: SpeechSynthesisEvent) => void) | null, onEnd?: () => void, slow = false, lang = pages[cur]?.lang || S.lang) {
    if (!synth) { toast(t("noSpeech")); return; }
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = SPEECH[lang]; const voice = pickVoice(lang); if (voice) u.voice = voice;
    u.rate = speechRate(S.rate, slow, lang);
    if (onBoundary) u.onboundary = onBoundary;
    u.onend = u.onerror = () => onEnd && onEnd();
    synth.speak(u);
  }
  function clearHighlight() { document.querySelectorAll(".w.speaking, .s.speaking").forEach(x => x.classList.remove("speaking")); }
  let readId = 0;   // Ignore onend callbacks from canceled read-aloud sessions.
  function stopSpeech() { readId++; if (synth) synth.cancel(); clearHighlight(); setReading(false); $("yourTurn").hidden = true; }

  $("reader").onclick = e => {
    if (moving) return;   // Do not read aloud while moving text boxes.
    const w = (e.target as HTMLElement).closest<HTMLElement>(".w"); if (!w) return;
    guide.follow(Number(w.dataset.i));
    stopSpeech();
    if (S.practice === "an") practice.choose(Number(w.dataset.i)); else sayWord(w);
  };
  /** Tapped word: once by default; optional whole–syllables–whole support. */
  function sayWord(w: HTMLElement) {
    const parts = [...w.querySelectorAll<HTMLElement>(".s")];
    const steps = wordSteps(w.dataset.word || "", parts.map(p => p.textContent || ""), S.wordPlayback);
    const my = readId;
    const step = (i: number) => {
      clearHighlight();
      if (my !== readId || i >= steps.length) return;
      const st = steps[i];
      (st.part === null ? w : parts[st.part]).classList.add("speaking");
      speak(st.text, null, () => { if (my === readId) step(i + 1); }, st.slow);
    };
    step(0);
  }

  let reading = false;
  function setReading(on: boolean) { reading = on; setReadBtn(); wake.busy(on); }
  function readPage() {
    const sp = speech; if (!sp) return;
    stopSpeech();
    const my = readId;
    const spans = [...$("reader").querySelectorAll(".w")];
    setReading(true);
    speak(sp.full, (ev: SpeechSynthesisEvent) => {
      if (my !== readId) return;
      if (ev.name && ev.name !== "word") return;
      const hit = sp.wordPos.find(p => ev.charIndex >= p.start && ev.charIndex < p.end) || sp.wordPos.find(p => p.start >= ev.charIndex);
      clearHighlight();
      if (hit) guide.follow(hit.i);
      if (hit && spans[hit.i] && S.highlight === "an") spans[hit.i].classList.add("speaking");
      if (hit && S.highlight === "an") document.querySelector(`#guideLine .w[data-i="${hit.i}"]`)?.classList.add("speaking");
    }, () => {
      if (my !== readId) return;
      const finished = reading;
      setReading(false); clearHighlight();
      $("yourTurn").hidden = !showYourTurn(finished ? "end" : "stop", S.turn);
    });
  }
  $<HTMLButtonElement>("readBtn").onclick = () => { if (reading) stopSpeech(); else readPage(); };
  $<HTMLButtonElement>("againBtn").onclick = readPage;

  // Change a page language: recognize photo pages again or replace the sample page.
  async function relang(pg: Page) {
    if (!pg.owner) {
      const next = await samplePage(S.lang);
      const index = pages.indexOf(pg);
      if (index < 0 || next.lang !== S.lang) return;
      pages[index] = next;
      render(); morphCheck();
      return;
    }
    touchPage(pg);
    pg.lang = S.lang;
    if (pg.canvas || pg.inputBlob) {
      Object.assign(pg, restarted(uid()));
      // Stored before recognition starts: a reload meanwhile must not bring back the old language and its check,
      // and a page that another tab has changed or deleted is not read again at all.
      restarts.set(pg, saveChange({ pages: [pg], lang: true }));
      recognition.enqueue(pg); recognition.run(); render();
    } else { saveChange({ pages: [pg], lang: true }); render(); }
  }

  // ---------- Start ----------
  let view: "read" | "workshop" = "read";
  function currentLocation(mode = view): BookLocation {
    return book ? { view: mode, bookId: book.id, pageId: pages[cur]?.id } : { view: "shelf" };
  }
  const writeLocation = (target: BookLocation, push: boolean) => nav.record(target, push);
  function syncLocation() { writeLocation(currentLocation(), false); }
  /** Show the open book in a view. History is already where it should be; only the page is updated. */
  function showView(mode: "read" | "workshop") {
    view = mode; atEnd = false; endNotice("photo");
    document.body.classList.toggle("reading", view === "read");
    $("adultUiLanguage").append($("uiLang"));
    closeEditEntry(); closeBookDialogs(); showScreen({ kind: "overview" }); showSettings(false);
    setReadingMode(false);
    document.body.classList.toggle("workshop", view === "workshop");
    comparing = false; setCompareBtn();
    outdated.hide(); $("start").hidden = true; $("app").hidden = false; $("dock").hidden = false; window.scrollTo(0, 0);
    syncLocation(); guardDeleting();
    bookMenu.close(); pageMenu.close();
    window.scrollTo(0, 0);
    wake.keepOn(true);
  }
  /** The navigation that led to the shelf or to the sample: only from there do photos start a new book. */
  let startTicket = -1;
  /** Not while a book is open or being opened: the new one would take its place in the history (#211). */
  const canStartBook = () => nav.isCurrent(startTicket);
  /** Show where a move, a link or a Back step leads (src/navigation.ts). A book already at hand saves a lookup. */
  async function show(route: Route) {
    // A blocked Back step leaves the ticket unchanged; an actual move stops preparation immediately,
    // including while decoding or accepted storage is pending. Accepted writes belong to the book's session.
    if (!nav.isCurrent(photoNavigation)) photoBatches.cancel();
    if (route.to === "stay") return;
    if (route.to === "shelf") { showShelf(); return; }
    // From the shelf, a book being deleted is not opened again, whether it is still at hand or not.
    const opened = route.to === "load" ? route.bookId : route.to === "open" && $("app").hidden ? book?.id : undefined;
    if (isDeleting(opened)) { showShelf(); return; }
    if (route.to === "sample" || (route.to === "open" && book?.demo)) startTicket = nav.current();
    if (route.to === "open") {
      if (route.pageId) cur = pages.findIndex(pg => pg.id === route.pageId);
      showView(route.view); render(); returnCheck.back(); return;
    }
    if (route.to === "sample") { openDemo(route.view); return; }
    await openBook(route);
  }
  function restoreLocation() {
    // Out of view, a book can have been changed in another tab: Forward opens it like a tap on the shelf.
    const open = book && (book.demo || !$("app").hidden) ? { bookId: book.id, view, pageIds: pages.map(pg => pg.id) } : null;
    return show(nav.restore({ open, cropOpen: !$("crop").hidden, current: currentLocation() }));
  }
  window.addEventListener("popstate", () => { restoreLocation(); });
  function closeEditors() { ocrRegionEditor.close(); phraseEditor.close(); practice.close(); closeBookDialogs(); }
  /** Home: back through the app's own history entries, also after deleting the book, so Back
   *  from the shelf never leads into a book that is no longer there. */
  function goHome() { closeEditors(); show(nav.go({ to: "shelf" })); }
  /** Leave the view of a book: nothing of it stays open, and the screen may go dark again. */
  function leaveView() {
    closeEditors(); endNotice("photo");
    wake.keepOn(false);
    stopSpeech(); closeEditEntry(); bookMenu.close(); pageMenu.close(); showScreen({ kind: "overview" }); hideUndo();
    document.body.classList.remove("workshop", "reading"); setReadingMode(false);
    $("app").hidden = true; $("dock").hidden = true; showSettings(false);
  }
  function showShelf() {
    const leaving = !$("app").hidden;
    leaveView(); outdated.hide();
    $("shelfUiLanguage").append($("uiLang"));
    $("start").hidden = false; startTicket = nav.current();
    writeLocation({ view: "shelf" }, false);
    if (leaving) saveLeaving();
    renderShelf(); window.scrollTo(0, 0);
  }
  /** Close the book-tools entry, ending any hold on it. */
  function closeEditEntry() { gate.close(); renderEditEntry(false); }
  /** Close the menu or question of the adult entry. If it had the focus, `next` gets it, so the keyboard keeps its place. */
  function leaveEditEntry(next = "editBookBtn") {
    const focused = [$("editEntry"), $("gateAsk")].some(box => box.contains(document.activeElement));
    closeEditEntry();
    if (focused) $(next).focus();
  }
  /** Another page: an unanswered question stays behind (#203), while an open menu follows the page shown. */
  function leaveQuestion() { if (!gate.open) leaveEditEntry(); }
  function renderEditEntry(on: boolean) {
    $("editEntry").hidden = !on;
    $("editBookBtn").setAttribute("aria-expanded", String(on));
    $<HTMLButtonElement>("correctPageBtn").disabled = pages[cur]?.status !== "done";
  }
  function enterWorkshop(correct = false) {
    if (!book) return;
    show(nav.go({ to: "workshop", bookId: book.id, pageId: pages[cur]?.id }));
    if (correct && pages[cur]?.status === "done") { showScreen({ kind: "check", guide: null }); render(); $<HTMLTextAreaElement>("text").focus(); }
  }
  const editEntryButton = $<HTMLButtonElement>("editBookBtn");
  // The parent gate: a deliberate hold opens the adult area, or two answers for whoever cannot hold (src/hold.ts).
  const gate = createParentGate({
    enabled: () => S.gate === "an",
    clock: { now: () => performance.now(), frame: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id) },
    progress: value => {
      editEntryButton.classList.toggle("holding", value !== null);
      const bar = $("holdBar"); bar.hidden = value === null;
      bar.querySelector("span")!.style.width = `${(value ?? 0) * 100}%`;
    },
    openChanged: renderEditEntry,
    // Shown beside the entry, not as a message at the top: that could replace the Undo of a deleted page.
    asking: question => {
      $("gateAsk").classList.toggle("show", question !== null);
      $("gateAskText").textContent = question ? t(question === "hold" ? "holdToEdit" : "gateAsk") : "";
      $("gateNoHold").hidden = question !== "hold";
      $("gateCancel").hidden = $("gateOpen").hidden = question !== "confirm";
    },
  });
  // The question has no time limit. Its safe answer comes first and has the focus, so a second tap or a held key opens nothing.
  $("gateNoHold").onclick = () => { gate.cannotHold(); $("gateCancel").focus(); };
  $("gateCancel").onclick = () => { closeEditEntry(); editEntryButton.focus(); };
  $("gateOpen").onclick = () => { gate.confirm(); $("readingAidsBtn").focus(); };
  editEntryButton.onclick = () => gate.press();
  // A long press must not turn into a context menu, callout or text selection, which can cancel the hold.
  editEntryButton.oncontextmenu = e => { if (S.gate === "an") e.preventDefault(); };
  editEntryButton.onpointerdown = e => {
    if (e.button !== 0 || S.gate !== "an") return;
    editEntryButton.setPointerCapture(e.pointerId); gate.start();
  };
  editEntryButton.onpointermove = e => {
    if (!gate.holding) return;
    const r = editEntryButton.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) gate.cancel();
  };
  editEntryButton.onpointerup = editEntryButton.onpointercancel = editEntryButton.onlostpointercapture = () => gate.cancel();
  editEntryButton.onkeydown = e => {
    if (S.gate === "an" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (!e.repeat) gate.start(); }
  };
  editEntryButton.onkeyup = e => {
    if (S.gate === "an" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); gate.cancel(); gate.press(); }
  };
  editEntryButton.onblur = () => gate.cancel();
  window.addEventListener("blur", () => gate.cancel());
  document.addEventListener("visibilitychange", () => { if (document.hidden) gate.cancel(); });
  $("openWorkshopBtn").onclick = () => enterWorkshop();
  $("readingSetupBtn").onclick = () => showSettings(true, true);
  // Reading aids: the same setup, opened on the reader's aids, such as coloured syllables (#267).
  $("readingAidsBtn").onclick = () => {
    showSettings(true, true);
    const aids = $<HTMLDetailsElement>("setup-aids"), summary = aids.querySelector("summary")!;
    aids.open = true;
    aids.scrollIntoView({ block: "start" });
    summary.focus({ preventScroll: true });
  };
  $("correctPageBtn").onclick = () => enterWorkshop(true);
  document.addEventListener("pointerdown", e => { if (!(e.target as Element).closest(".reading-entry")) closeEditEntry(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && gate.active) { closeEditEntry(); $<HTMLButtonElement>("editBookBtn").focus(); } });
  $("readBookBtn").onclick = () => {
    if (!book) return;
    saveLeaving(); show(nav.go({ to: "reading", bookId: book.id, pageId: pages[cur]?.id }));
  };
  $<HTMLButtonElement>("homeBtn").onclick = () => goHome();
  $("home").onclick = () => goHome();
  $("home").onkeydown = e => { if (e.key === "Enter") goHome(); };

  // "Photograph a page" opens the camera; saved photos, several at once, are their own choice (#270).
  // Laptops ignore `capture`: there the photo action opens the saved photos, several at once.
  const drop = $("drop");
  // The device opens its camera or photos only within the tap itself. A tap while a book is opening asks for
  // none, so that no photo is taken in vain; photos that still come late, over an open book, are left out.
  const askPhotos = (input: "camera" | "file") => { if (canStartBook()) $(input).click(); };
  const startBook = (files: File[]) => { if (canStartBook()) { newBook(); addFiles(files); } };
  drop.onclick = () => askPhotos(camera ? "camera" : "file");
  $("savedPhotosBtn").hidden = !camera;
  $("savedPhotosBtn").onclick = () => askPhotos("file");
  const startWithPhotos = (e: Event) => { const inp = e.target as HTMLInputElement; startBook([...(inp.files ?? [])]); inp.value = ""; };
  $in("camera").onchange = startWithPhotos;
  $in("file").onchange = startWithPhotos;
  // With books, the last tile on the shelf asks for the language and where the photos come from (#211).
  const newBookDialog = $<HTMLDialogElement>("newBookDialog"), newBookBtn = $("newBookBtn");
  $("newBookCamera").hidden = !camera;
  newBookBtn.onclick = () => { if (!canStartBook()) return; newBookDialog.showModal(); $(camera ? "newBookCamera" : "newBookSaved").focus(); };
  $("newBookCamera").onclick = () => { newBookDialog.close(); askPhotos("camera"); };
  $("newBookSaved").onclick = () => { newBookDialog.close(); askPhotos("file"); };
  for (const target of [drop, newBookBtn]) {
    ["dragenter", "dragover"].forEach(t => target.addEventListener(t, e => { e.preventDefault(); target.classList.add("over"); }));
    ["dragleave", "drop"].forEach(t => target.addEventListener(t, e => { e.preventDefault(); target.classList.remove("over"); }));
    target.addEventListener("drop", e => startBook([...(e.dataTransfer?.files ?? [])]));
  }
  document.addEventListener("paste", e => {
    const images = [...(e.clipboardData?.files || [])].filter(file => file.type.startsWith("image/"));
    if (!images.length || outdated.open) return;
    if ($("app").hidden || book?.demo) { startBook(images); return; }
    whenCurrent(() => { addFiles(images); }, false);
  });

  // ---------- Sample page (#265) ----------
  // A self-made page recognised beforehand (src/sample.ts): it opens without a photo and without
  // waiting for recognition. If the prepared data is unavailable, the text is still readable.
  const prepared: Record<string, Promise<Partial<Page> | null>> = {};
  function samplePage(lang: string): Promise<Page> {
    const files = sampleFiles(lang);
    prepared[lang] ??= fetch(files.data).then(r => (r.ok ? r.json() : null)).catch(() => null);
    return prepared[lang].then(data => {
      if (!data) delete prepared[lang];   // Try again next time.
      // A fresh copy each time: reading settings rewrite the text of each paragraph.
      const page = data ? { ...structuredClone(data), img: abs(files.photo), clean: abs(files.clean) } : { img: null, text: SAMPLE_TEXT[lang] ?? SAMPLE_TEXT.da };
      return { lang, ...page, id: "sample-page", status: "done", progress: 1 } as Page;
    });
  }
  /** What the parent tries in the sample, never saved: undefined shows the reader's own choice. */
  let sampleColours: boolean | undefined;
  /** The reading mode shown: the reader's own, or in the sample what the parent tries (src/sample.ts). */
  const shownMode = () => (book?.demo ? trialMode(S.mode, sampleColours) : S.mode);
  async function openDemo(mode: "read" | "workshop") {
    const ticket = nav.current();
    const page = await samplePage(S.lang);
    if (!nav.isCurrent(ticket)) return;   // The parent has gone elsewhere meanwhile.
    newBook(true);
    sampleColours = undefined;
    pages.push(page);
    cur = 0; showView(mode); render();
    if (!trial.on()) getWorker(S.lang); // Preload recognition in the background.
  }
  function renderSampleBar() {
    const bar = $("sampleBar");
    bar.hidden = !book?.demo || view !== "read";
    if (bar.hidden) return;
    $("sampleCompare").closest<HTMLElement>(".sample-row")!.hidden = !pages[cur]?.img;
    $("samplePhotoBtn").setAttribute("aria-pressed", String(comparing));
    $("sampleReadBtn").setAttribute("aria-pressed", String(!comparing));
    $("samplePhotoBtn").classList.toggle("on", comparing);
    $("sampleReadBtn").classList.toggle("on", !comparing);
    $("sampleSylBtn").setAttribute("aria-pressed", String(showsColours(shownMode())));
  }
  const compareSample = (on: boolean) => { comparing = on; setCompareBtn(); render(); };
  $("samplePhotoBtn").onclick = () => compareSample(true);
  $("sampleReadBtn").onclick = () => compareSample(false);
  // Coloured syllables on the same sentence, at once, and off again; the saved reading settings stay.
  $("sampleSylBtn").onclick = () => { sampleColours = !showsColours(shownMode()); render(); };
  // The parent's own first page: the same photo choice as "Photograph a page" on the shelf.
  $("sampleOwnBtn").onclick = () => $("drop").click();
  $("sampleExitBtn").onclick = () => goHome();
  // With books on the shelf, the introduction is there on demand (#259).
  $("startHelpBtn").onclick = () => {
    const open = $("start").classList.toggle("show-intro");
    $("startHelpBtn").setAttribute("aria-expanded", String(open));
    if (open) $("startIntro").scrollIntoView({ block: "nearest" });
  };
  $<HTMLButtonElement>("demoBtn").onclick = () => show(nav.go({ to: "book", bookId: "sample" }));

  // Show the install button when the browser offers installation (Chrome, Edge, Samsung Internet).
  interface InstallPrompt extends Event { prompt(): Promise<void> }
  let installEvt: InstallPrompt | null = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e as InstallPrompt; $("installRow").hidden = false; });
  window.addEventListener("appinstalled", () => { $("installRow").hidden = true; });
  $<HTMLButtonElement>("installBtn").onclick = async () => { if (installEvt) { await installEvt.prompt(); installEvt = null; $("installRow").hidden = true; } };

  // Offline use and installation (Add to Home Screen), unavailable in embedded previews.
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* May be disallowed in preview windows. */ });
  }

  applySettings();
  applyTexts();

  restoreLocation();
