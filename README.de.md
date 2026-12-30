# Læsehjælper

[![CI](https://github.com/eikrad/laesehjaelper/actions/workflows/ci.yml/badge.svg)](https://github.com/eikrad/laesehjaelper/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

*Dänisch für „Lesehelfer“. · [Dansk](README.da.md) · [English](README.md)*

Fotografierte Seiten aus Kinderbüchern leichter lesbar machen. Der Text wird per Texterkennung (OCR) erkannt und direkt auf der Seite ersetzt: Die Bilder bleiben, wo sie sind, aber der Text steht in einer gut lesbaren Schrift mit farbigen Silben oder Silbenbögen. Alternativ lässt sich der Text allein anzeigen, groß und mit viel Abstand. Gedacht für Kinder, die lesen lernen, und für Menschen mit Legasthenie. Unterstützt dänische, deutsche und englische Bücher.

Alles läuft lokal im Browser. Es werden keine Fotos hochgeladen.

**Ausprobieren:** https://eikrad.github.io/laesehjaelper/

## So funktioniert es

1. Fotografiere die Seiten oder wähle gespeicherte Fotos und schneide sie nacheinander zu.
2. Prüfe jede Seite: Vergleiche das Foto mit dem erkannten Text und tippe auf „Stimmt – weiter“. Die erste Seite öffnet sich direkt nach dem letzten Foto.
3. Gib dem Buch einen Titel oder lass ihn weg, und tippe auf „Fertig – lesen“. Das Buch öffnet sich auf Seite 1.

Du kannst jederzeit aufhören. Die Werkstatt zeigt, wie viele Seiten noch nicht geprüft sind, und „Weiter prüfen“ macht mit ihnen weiter.

## Funktionen

- Zwei Ansichten: die Buchseite mit dem neuen Text an der ursprünglichen Stelle oder nur der Text
- Oberfläche auf Dänisch, Deutsch oder Englisch. Beim ersten Start übernimmt die App die Sprache des Geräts (Dänisch, wenn das Gerät keine der drei nutzt); eine unter DA / DE / EN gewählte Sprache wird gespeichert und bleibt. Die Buchsprache ist eine eigene Einstellung: Wähle sie auf der Startseite („Das Buch ist auf …“), bevor du fotografierst; stehen Bücher im Regal, findest du dieselbe Auswahl unter „Neues Buch“. Beim ersten Start ist auch sie die Sprache des Geräts; danach bleibt sie wie gewählt und ändert sich nie mit der App-Sprache. Auch das erste Foto eines neuen Buchs zeigt die Buchsprache („Sprache des Buchs · Dänisch“): Mit „Ändern“ wählst du vor der Texterkennung eine andere, für alle Fotos dieser Auswahl, und das nächste neue Buch beginnt mit ihr. Übernimmst du das Foto einfach, bleibt die Sprache ohne zusätzlichen Tipp; Abbrechen legt kein Buch an und lässt die bisherige Wahl. Jedes Buch behält seine eigene Sprache: Später hinzugefügte Fotos werden in der Sprache des Buchs gelesen, und die Beispielseite nutzt die Buchsprache.
- Texterkennung (Dänisch, Deutsch, Englisch) mit [PP-OCR](https://github.com/PaddlePaddle/PaddleOCR). Sie machte auf unseren Testfotos aus vier dänischen Büchern weniger als ein Drittel so viele Wortfehler wie Tesseract, wurde aber auch mit diesen Fotos eingestellt; mit echten deutschen und englischen Büchern ist sie noch nicht erprobt. Sie läuft auf dem Gerät, lädt für die erste Seite etwa 14 MB von der eigenen Adresse der App und funktioniert danach ohne Internet, wenn genug Platz für die Dateien ist; nach einem Update der App braucht sie vielleicht noch einmal Internet
- Die ältere Texterkennung mit [Tesseract.js](https://github.com/naptha/tesseract.js) wird in Browsern von vor 2023 (vor Safari 16.4) verwendet und wenn die neue nicht funktioniert; die App sagt das dann. Für Erwachsene → Leseeinstellungen → App und Informationen → „Neue Texterkennung“ schaltet auf sie zurück
- Silbentrennung auf Basis der TeX-Trennmuster für Dänisch, Deutsch und Englisch ([hyphen](https://github.com/ytiurin/hyphen))
- Silben in abwechselnden Farben (blau/rot, Farben frei wählbar), als Bögen oder beides
- Wortteile (Dänisch): zusammengesetzte Wörter werden in bekannte Teile zerlegt, Beugungsendungen gedämpft (z. B. sommer|fugl|ene)
- Schriften: Andika (Standard), OpenDyslexic, Atkinson Hyperlegible, Lexend, Verdana
- Schriftgröße, Buchstaben- und Zeilenabstand sowie Hintergrundfarbe einstellbar
- Kurze Zeilen mit 2–3 Wörtern in der Textansicht (wählbar)
- Die optionale Zeilenhilfe hat eine Bildtaste direkt unter der Seite. Wähle „Leselineal“ oder „Eine Zeile“ unter Für Erwachsene → Leseeinstellungen → Lesehilfen: „Leselineal“ blendet den Rest der Seite hinter einem hellen Schleier sanft aus und lässt die aktuelle Zeile klar stehen; „Eine Zeile“ bricht den Text mit größerer Schrift neu um und zeigt jeweils eine Zeile. Beides funktioniert auf der Buchseite und in der Textansicht, folgt dem Vorlesen und ist für jeden Leser zunächst ausgeschaltet. Die Schnelltaste stellt die gewählte Hilfe wieder her und behält beim Aus- und Einschalten auf derselben Seite die Zeile bei. Nutze die Pfeile oder ↑/↓, wische senkrecht über die Zeilenanzeige oder tippe ein Wort an, um seine Zeile auszuwählen und es zu hören.
- Optionales „Wörter aus dem Buch üben“ unter Für Erwachsene → Leseeinstellungen → Gemeinsam lesen und üben lässt jeden Leser Wörter aus einem Buch ausdrücklich speichern. „Meine Übungswörter“ ist dann ein Symbol mit zwei Karten in der Leseleiste. Erst selbst lesen, bei Bedarf das ganze Wort hören, den Satz zeigen und zur Seite zurückkehren. Ein Erwachsener kann bekannte Wörter behalten oder entfernen. Zuerst Erkennungsfehler berichtigen. Nach Änderungen oder dem Löschen einer Seite sind alte Kontextlinks nicht mehr verfügbar. Wörter bleiben getrennt nach Leser und Buch auf dem Gerät und werden nicht ins EPUB exportiert.
- Im Buchwerkstattbereich kann ein Erwachsener mit „Sinngruppen markieren“ natürliche Wortgruppen wählen und eine Vorschau ansehen. Speichern öffnet die Textansicht; das Kind kann Markierungen mit einem Symbol in der Leseleiste zeigen oder ausblenden; es bleibt hervorgehoben, solange sie zu sehen sind. Sie sind für jeden Leser zunächst aus. Markierungen wählen normale Zeilen; kurze Zeilen blenden sie aus. Textkorrekturen machen alte Grenzen ungültig. App-EPUBs behalten die Anmerkungen zum Wiederimport; exportierte Seiten zeigen keine Markierungen.
- Mehrere Leser: Jedes Kind hat eigene Einstellungen für Schrift, Abstände, Silben und Vorlesen
- Gemeinsam lesen: ein paar offene Fragen pro Seite für den Erwachsenen, auch eigene Fragen, hinter einem Sprechblasen-Knopf in der unteren Leiste (zuschaltbar)
- „Buch ⋯“ → „Tipps zum gemeinsamen Lesen“ in der Buchwerkstatt öffnet fünf kurze Hinweise für Erwachsene in einem kleinen Fenster. Sie funktionieren offline.
- Ein Wort antippen und einmal hören. Unter Für Erwachsene → Leseeinstellungen → Vorlesen → „Beim Antippen eines Wortes“ kann jeder Leser ganzes Wort → langsame einzelne Silben → ganzes Wort wählen, auch auf Dänisch. Wörter mit nur einem Teil werden in beiden Modi einmal gelesen. Neue und bisherige Leser ohne gespeicherte Auswahl starten mit einmaliger Wortwiedergabe.
- Die ganze Seite vorlesen lassen, mit Markierung des gerade gelesenen Worts, langsam oder normal; danach ist das Kind dran („Noch mal hören“)
- Einstellung „Bindestriche im Buch“: für Lesebücher, die Wörter selbst mit Bindestrich oder Punkt in Silben trennen („Scho-ko-la-de“, „Scho·ko·la·de“); Zeichen, die die Texterkennung übersieht, werden im Foto gefunden
- Schräge Fotos werden gerade gerückt, und vermeintlicher „Text“ in Zeichnungen wird aussortiert
- „Buch ⋯“ → „Gesamtes Buch neu erkennen“ in der Werkstatt zeigt vorab, welche Seiten bearbeitet oder geschützt werden, kein Originalfoto haben oder bereits verarbeitet werden. Manuelle Textkorrekturen, Textpositionen, Sinngruppen und OCR-Ausschlussbereiche bleiben standardmäßig geschützt; ebenso ältere oder importierte Seiten ohne verlässlichen Bearbeitungsverlauf. Ihre ausdrückliche Freigabe erlaubt das Ersetzen von Korrekturen und Positionen. Die optionale automatische Seitenerkennung verwendet die gespeicherten Originalfotos; ohne sie bleibt der Zuschnitt unverändert. Wird keine Seite gefunden, bleibt der bisherige Zuschnitt erhalten; ein neu erkannter Zuschnitt entfernt Ausschlussbereiche. Fortschritt und Einzelergebnisse bleiben über die Aktion erreichbar; ein Abbruch beendet noch die aktuelle Seite. Fehler, Löschungen und neuere Änderungen überschreiben keine vorhandenen Inhalte. Reihenfolge, Seitenlinks, Sprache und eigene Fragen bleiben erhalten. Alles bleibt auf dem Gerät.
- Jede Seite wird viermal gelesen (normal und mit ausgeglichenem Hintergrund in drei Größen), und die Ergebnisse werden kombiniert. So wird auch Text auf getönten Bildern erkannt, und das Ergebnis hängt weniger vom Zuschnitt ab
- Jede Seite prüfen: „Text prüfen“ in der Werkstatt zeigt das Foto und den erkannten Text zusammen, übereinander oder ab 840 px nebeneinander. Korrigiere den Text und tippe auf „Stimmt – weiter“, um das Buch der Reihe nach durchzugehen; die Seitenliste zeigt, welche Seiten geprüft sind. Eine Seite, die noch auf ihren Text wartet, lässt sich überspringen, und „Neu zuschneiden“ beginnt noch einmal beim Foto. Nach neuen Fotos führt die App durch die neuen Seiten und endet mit dem Buchtitel; unterwegs hinzugefügte Fotos kommen zu den Seiten dazu, die noch fehlen; „Weiter prüfen“ in der Werkstatt führt durch alle Seiten, die noch nicht geprüft sind. Geprüfte Seiten bleiben im EPUB-Export der App geprüft. Wird eine Seite neu erkannt, muss sie erneut geprüft werden; nach einer Textkorrektur nicht.
- Erkannten Text korrigieren; eigene Silbengrenzen mit `·` setzen (z. B. `O·ma`)
- Geprüfte Korrekturen für Lesewörter ergänzen die Trennmuster: etwa `hun·den`, `O·ma` und `ap·ple`. Die kleinen Listen umfassen häufige dänische, deutsche und englische Wörter und erhalten Schreibweise sowie Groß- und Kleinschreibung.
- Textfelder auf der Buchseite mit dem Finger verschieben oder vergrößern („Seite ⋯“ → „Textfelder verschieben“), z. B. wenn der neue Text in ein Bild ragt. Manuell vergrößerte Felder passen ihre Schrift unabhängig von anderen Absätzen bis zur gewählten Schriftgröße an. Eine enge Fußzeile hält eine vergrößerte Sprechblase dadurch nicht mehr klein. Beim reinen Verschieben bleibt die automatische Größenangleichung erhalten.
- Unter „Seite ⋯“ → „Bereiche von der Erkennung ausschließen“ lassen sich Rechtecke zeichnen oder Prozentgrenzen eingeben, etwa für Fußzeilen. Speichern startet die Erkennung neu und ersetzt manuelle Textkorrekturen. Die Bereiche bleiben bei der Seite und werden im App-EPUB mitgespeichert. Erneutes Zuschneiden oder Ersetzen des Fotos setzt sie zurück. Das Originalfoto bleibt erhalten; ausgeschlossene Bereiche werden nicht in den Lesetext übernommen.
- Überschriften bleiben größer als der Fließtext, fett Gedrucktes wird erkannt und fett gesetzt (korrigierbar mit `*Wort*`)
- Mit einem Tipp den Originaltext einblenden, um Erkennungsfehler zu finden
- Der Lesemodus behält die Seite, die Seitenpfeile und die Lesehilfen bei; Vorbereitung und Einstellungen werden ausgeblendet. Auf Tablets und Laptops füllt er den ganzen Bildschirm ohne Browserleisten (Fullscreen API), und wer den Vollbildmodus mit der Systemgeste verlässt, beendet auch den Lesemodus. Auf dem iPhone und in der installierten App bleibt der Lesemodus wie bisher
- Bücherregal zuerst: Gespeicherte Bücher lassen sich über große Cover öffnen, unter denen nur der Titel steht. Ein schmaler Balken auf dem Cover zeigt, wo im Buch die Seite liegt, zu der zuletzt geblättert wurde; dort öffnet sich das Buch wieder. Nur einen Link zu einer Seite zu öffnen, ändert daran nichts. Der Balken zeigt eine Stelle, nicht was gelesen wurde, und ein Buch mit einer Seite hat keinen. Vorleseprogramme nennen die Seitenzahl und „Auf Seite … weiterlesen“. Die letzte Kachel, „Neues Buch“, fragt nach der Sprache des Buchs und woher die Fotos kommen. Was Erwachsene brauchen, steht in einer ruhigen Reihe unter den Covern: „Beispiel ausprobieren“, „Wie funktioniert das?“ (die Einführung bei Bedarf), die App-Sprache, das Laden eines E-Books, die Installation und „Über Læsehjælper“. Ohne Bücher ist das Regal selbst die Einführung: ein Satz dazu, was mit einer Seite passiert, ein selbst gemachtes Beispiel einer Seite, wie sie standardmäßig gelesen wird, „Beispiel ausprobieren“ (ganz ohne Buch) und „Eine Seite fotografieren“ nebeneinander sowie der Hinweis, dass Fotos und Bücher auf diesem Gerät bleiben. App-Sprache und das Öffnen eines E-Books aus Læsehjælper stehen darunter bei „Weitere Möglichkeiten“. Bücher, Seitenreihenfolge und Lesestand bleiben auf dem Gerät.
- Das Beispiel ist eine kurze, selbst gemachte Seite mit Bild in der Buchsprache, die schon erkannt ist. Sie öffnet sich deshalb sofort in der echten Leseansicht, ohne Foto und ohne auf die Texterkennung zu warten. Unter der Kopfzeile wechselt „Vergleichen“ zwischen „Foto vom Buch“ und „Leseansicht“, immer eine Ansicht auf einmal. „Farbige Silben ausprobieren“ zeigt die freiwillige Hilfe auf derselben Seite und nimmt sie wieder weg; sie gilt nur im Beispiel und ändert nie die gespeicherten Leseeinstellungen (siehe „Was sagt die Forschung?“). „Eigene Seite fotografieren“ beginnt das erste eigene Buch der Familie, und „Zurück zum Bücherregal“ verlässt das Beispiel. Das Beispiel belegt nie einen Platz im Regal und lässt sich jederzeit wieder öffnen.
- Dasselbe Buch kann in mehreren Tabs gelesen werden. Wurde es in einem geändert, sagen es die anderen, sobald ein Erwachsener in die Werkstatt zurückkommt oder Fotos hinzufügen, zuschneiden, etwas markieren oder das ganze Buch neu erkennen will. Sie zeigen nicht gespeicherten Text zum Kopieren und laden die neueste Fassung. In einem Tab, der nur zum Lesen dient, kann man weiterlesen.
- Ein Foto, das sich nicht zum Speichern vorbereiten lässt, etwa weil dem Gerät Speicher fehlt, ersetzt die Seite auf dem Gerät nicht. Die App nennt die Seite, und „Erneut speichern“ versucht es noch einmal. Lässt sich das Bild ohne den gedruckten Text nicht erstellen, wenn dasselbe Foto erneut erkannt wird, behält die Seite ihren bisherigen Text und ihr Bild.
- Fotografieren: „Eine Seite fotografieren“ öffnet direkt die Kamera des Geräts; „Gespeicherte Fotos wählen“ direkt darunter wählt ein oder mehrere gespeicherte Fotos auf einmal. Stehen Bücher im Regal, fragt „Neues Buch“ zuerst: „Foto aufnehmen“ oder „Gespeicherte Fotos wählen“. In der Werkstatt fragen das „+“ hinter den Miniaturen („Seiten hinzufügen“), „Seite davor einfügen“, „Seite danach einfügen“ und „Foto ersetzen“ dasselbe. Die eigene Kamera-Auswahl ist nötig, weil Chrome ab Android 14 für eine reine Bildauswahl die Fotoauswahl ohne Kamera öffnet.
- Lesen und Bücher vorbereiten haben getrennte Ansichten. Beim Lesen steht die vollständige Buchseite über einer kompakten Leiste mit Vorlesen und einer Bildtaste für die Zeilenhilfe, zwischen großen runden Tasten zum Umblättern; auf Tablets im Querformat und Laptops sitzen sie an den Bildschirmrändern neben der Seite, wo die Daumen liegen. Nach der letzten Seite kommt ein ruhiges Buchende mit der Wahl, zurück zu den Büchern zu gehen oder das Buch noch mal von vorn zu lesen. Aa enthält Schriftgröße und Ansicht sowie passende Optionen für die Textansicht. Oben stehen der Buchtitel und eine gut lesbare Seitenangabe. „Für Erwachsene“ ist ein unauffälliges Symbol in der Ecke, ein Erwachsener mit einem Kind, und beim Lesen der einzige Weg in den Erwachsenenbereich. Das Menü beginnt mit „Lesehilfen“: Das öffnet die Leseeinstellungen bei den Hilfen, etwa farbigen Silben, und sagt, für wen eine Änderung gilt: Mit einem genannten Leser („Leser: Emma“) sind Ansicht, Originalseite, gemeinsames Lesen, Elternschutz, der Versuch mit neuer Texterkennung und App-Sprache für alle Leser gleich, und alles andere gilt nur für diesen Leser; mit dem einen Leser, den die App selbst angelegt hat, gelten Änderungen für alle Bücher, die mit diesen Einstellungen gelesen werden. Darunter folgen alle Leseeinstellungen und, unter „Dieses Buch“ zusammengefasst, „Diese Seite korrigieren“ und „Buch bearbeiten“; Buchsprache und gedruckte Silbenbindestriche werden in der Werkstatt eingestellt („Buch ⋯“ → „Bucheinstellungen“). Zurück führt über das Lesen zum Regal, und Seitenlinks bleiben nach dem Neuladen erhalten.
- Die Buchwerkstatt hat eine Kopfzeile: „Zurück zum Lesen“, den bearbeitbaren Buchtitel und „Buch ⋯“ mit Export, Erkennung des ganzen Buchs, Einstellungen, Lesetipps und Buch löschen. Die gewählte Seite hat eine Hauptaktion „Text prüfen“ und ein Menü „Seite ⋯“ mit ihren Werkzeugen. Die Werkstatt öffnet sich mit der fertigen Seite; „Text prüfen“ zeigt stattdessen das Foto mit seinem Text, und „Zurück zum Buch“ führt zurück. Vorschauen zeigen Seitennummer und Status (etwa „Bereit“ oder „Geprüft“) ohne eigene Werkzeugtasten. Unter 840 px bilden sie einen kompakten horizontalen Streifen; auf breiteren Bildschirmen bleibt die Liste neben der gewählten Seite. Über den Seiten steht, wie viele noch nicht geprüft sind. Die Menüs funktionieren mit Touch, Maus und Tastatur. „Zurück zum Lesen“ führt zur gewählten Seite; „Für Erwachsene“ → „Diese Seite korrigieren“ beim Lesen öffnet das Foto mit dem Text, bereit zum Tippen.
- Ein Elternschutz verlangt, das Symbol „Für Erwachsene“ zwei Sekunden gedrückt zu halten, und zeigt den Fortschritt in einem Balken darunter. Das funktioniert mit Touch, Maus, Enter und Leertaste. Ein kurzes Tippen erklärt es; wer keine Taste gedrückt halten kann, wählt dort „Ich kann nicht gedrückt halten“ und bestätigt mit „Öffnen“, ohne Zeitbegrenzung. Der Schutz ist bei neuen Installationen an und lässt sich unter Für Erwachsene → Leseeinstellungen → App und Informationen ausschalten; Geräte, auf denen die App schon benutzt wurde, behalten ihre Wahl. Er verhindert versehentliches Tippen und ist keine Sicherheitssperre.
- Zuschneiden: Ecken und gebogene Kanten einer Seite in der Bildmitte werden anhand ihres Umrisses automatisch vorgeschlagen und entzerrt, auch wenn ein Rand aus dem Foto läuft. Ecken und gebogene Kanten lassen sich nachziehen; manuelle Korrekturen haben Vorrang vor der Automatik und bleiben für späteren Zuschnitt gespeichert. „Abbrechen“ (oder Escape) lässt ein Foto aus, ohne eine Seite anzulegen; bei mehreren Fotos heißt die Taste „Bild überspringen“, und das nächste Foto öffnet sich. Wird ein neuer Zuschnitt oder ein Ersatzfoto abgebrochen, bleibt die Seite unverändert; wird das einzige Foto eines neuen Buchs abgebrochen, geht es ohne leeres Buch zurück zum Bücherregal.
- Wähle in der Werkstatt eine Seite aus und nutze „Seite ⋯“ → „Nach vorne“ oder „Nach hinten“ zum Sortieren. „Seite davor einfügen“ und „Seite danach einfügen“ ergänzen fehlende Fotos an dieser Stelle, auch mehrere in der gewählten Reihenfolge. „Foto ersetzen“ behält die Position und den Seitenlink bei; erst nach dem Bestätigen des Zuschnitts ersetzen das neue Foto und der erkannte Text den bisherigen Inhalt. Der Ersetzungsschritt erklärt vor dem Öffnen der Kamera oder der Fotoauswahl, dass manuelle Textkorrekturen verloren gehen. „Seite ⋯“ → „Seite löschen“ löscht die gewählte Seite; „Seite gelöscht“ bietet 10 Sekunden lang „Rückgängig“ an, auch nach dem Neuladen, und stellt die Seite mit Foto, Text und Korrekturen an ihrer Stelle wieder her. Nur das zuletzt Gelöschte lässt sich zurückholen. Die einzige Seite eines Buchs lässt sich nicht löschen; lösche stattdessen das Buch („Buch ⋯“ → „Buch löschen“), das um ein zweites Tippen bittet.
- E-Book: ein Buch als EPUB 3 speichern (feste Seiten, lässt sich in jeder Lese-App öffnen) und verlustfrei wieder laden
- PDF: „Buch ⋯“ → „Als PDF speichern“ in der Buchwerkstatt lädt ein druckbares Buch mit demselben Seitenlayout wie das EPUB herunter, einschließlich Bildern, Silbenfarben und Bögen. Die Schriften werden eingebettet, und der Text bleibt auswählbar. Die Seiten behalten die Proportionen des Fotos; beim Drucken auf A4 „An Seite anpassen“ wählen. Der Export läuft auf dem Gerät und funktioniert auch offline: Ist die gewählte Schrift nicht verfügbar, verwendet das PDF die mitgelieferte OpenDyslexic-Schrift und weist darauf hin.
- Als App installierbar und offline nutzbar
- Der Bildschirm bleibt an, solange ein Buch offen ist, damit er nicht mitten auf einer Seite dunkel wird; nach 10 Minuten ohne Berührung oder Vorlesen darf er wieder ausgehen (in Browsern mit der Screen Wake Lock API)

## Entwicklung

```bash
npm install
npm run build       # erzeugt dist/
npm run typecheck   # TypeScript (strict)
npm run lint        # Biome für TypeScript
npm test            # Unit-Tests (Vitest)
npm run test:e2e    # End-to-End-Tests in Chromium (Playwright)
```

Die CI (`.github/workflows/ci.yml`) führt bei jedem Push und Pull Request Lint, Typ-Check, Unit-Tests, Build und End-to-End-Tests aus. `main` wird nur dann auf GitHub Pages veröffentlicht, wenn alles grün ist.

## Aufbau

Das Projekt ist in TypeScript geschrieben (strict).

- `src/index.html`: HTML und CSS der Seite
- `src/app.ts`: App-Logik (Oberfläche, Texterkennung, Bücherregal)
- `src/layout.ts`: macht aus dem rohen OCR-Ergebnis saubere Textzeilen und Absätze mit Position (filtert Bildrauschen)
- `src/ppocr/`: die Texterkennung mit PP-OCR und ONNX Runtime (Worker, Dateien und dänische Korrekturen)
- `src/pagedetect.ts`: findet die Seite auf dem Foto und entzerrt sie (OpenCV), auch gewölbte Seiten
- `src/pagecurve.ts`: passt glatte Kantenkurven an den erkannten Seitenumriss an
- `src/page-check.ts`: Status der Seiten, der Weg durch ein Buch beim Prüfen und welche Berührungen als Bestätigung zählen
- `src/silben.ts`: Silbentrennung (Dänisch, Deutsch, Englisch)
- `src/syllable-words.ts`: geprüfte Wortkorrekturen für Lesesilben
- `src/guide.ts`, `src/guide-view.ts`: sichtbare Textzeilen und die optionale Zeilenhilfe
- `src/db.ts`: Speicherung der Bücher auf dem Gerät (IndexedDB)
- `src/epub.ts`: EPUB-Export und -Import
- `src/pdf.ts`, `src/pdf-layout.ts`: PDF-Erzeugung und Vermessung des Textlayouts für den Export
- `src/prep.ts`: Bildaufbereitung für die Texterkennung (Hintergrundausgleich)
- `src/sw.ts`: Service Worker (offline, Installation)
- `src/types.ts`: gemeinsame Typen
- `build.ts`: baut `dist/` mit esbuild und kopiert Tesseract-, OpenCV- und Sprachdateien; `build-ppocr.ts` prüft und kopiert die Dateien von PP-OCR
- `tests/`: Unit-Tests, End-to-End-Tests und selbst erstellte Testseiten
- `docs/research/`: die Literaturübersichten hinter „Was sagt die Forschung?“ (auf Englisch)

## Was sagt die Forschung?

Læsehjælper ist ein Lesewerkzeug, keine Behandlung. Die Einstellungen beruhen auf dem, was Studien mit Leseanfängern und Kindern mit Legasthenie zeigen. Die vollständigen Literaturübersichten mit allen Quellen (auf Englisch) liegen in [docs/research](docs/research/README.md).

**Am meisten hilft keine Einstellung auf dem Bildschirm.**

- **Unterricht:** Systematisches, frühes Üben von Buchstaben, Lauten und Lautieren ist die am besten belegte Hilfe bei Legasthenie. Die Effekte sind mittelgroß und in den ersten Schuljahren und mit mehr Stunden größer (Hall u. a. 2023; McArthur u. a. 2018; Galuschka u. a. 2014). In einer dänischen Studie sank mit Kleingruppenunterricht der Anteil der Risikokinder, die am Ende der 1. Klasse kaum lesen konnten, von 37 % auf 15 % (Gellert u. a. 2024). Læsehjælper ersetzt diesen Unterricht nicht. Dänisch gehört zu den Sprachen, in denen sicheres Lesen am längsten dauert (Seymour u. a. 2003).
- **Üben mit einem Erwachsenen:** Eltern helfen am meisten, wenn sie zuhören, während ihr Kind liest, und bei bestimmten Fertigkeiten helfen – mehr als wenn sie nur vorlesen (Sénéchal & Young 2008). In einer dänischen Studie mit 1.587 Zweitklässlern verbesserten ein paar Bücher und einfache Tipps das Lesen: die Mühe loben, über die Geschichte sprechen, nicht jeden kleinen Fehler verbessern (Andersen & Nielsen 2016). Lese-Apps wirken viel besser, wenn ein Erwachsener dabei ist (McTigue u. a. 2020).

Die optionalen Tipps in der Werkstatt beruhen auf Andersen & Nielsen (2016) und Sénéchal & Young (2008), unten zitiert. Die dänische Studie untersuchte Bücher und Elternberatung gemeinsam; dieser App-Abschnitt wurde nicht getestet.

**Die Einstellungen helfen weniger, und nicht jedem Kind:**

- **Abstand:** Mehr Abstand zwischen den Buchstaben verringert bei manchen Kindern die Lesefehler, aber die Studien sind uneinig, viele finden keinen Unterschied im Tempo, und der Effekt betrifft nicht nur Kinder mit Legasthenie (Zorzi u. a. 2012; Hakvoort u. a. 2017; Łuniewska u. a. 2022). Mehr Buchstabenabstand ohne mehr Wortabstand bremst das Lesen (Galliussi u. a. 2020); Læsehjælper vergrößert den Wortabstand deshalb automatisch.
- **Kurze Zeilen** helfen manchen Kindern mit Legasthenie, vor allem bei schwacher visueller Aufmerksamkeit; andere lesen mit normalen Zeilen besser. Die Studien untersuchten Jugendliche, keine jungen Kinder (Schneps u. a. 2013).
- **Zeilenhilfe:** In einer Studie mit 177 Erwachsenen erhöhten manche digitalen Lineale das Lesetempo, ohne das Verständnis zu verbessern (Niklaus u. a. 2023). Ein Nutzen unserer Maske oder Einzelzeilenansicht für junge Kinder ist damit nicht belegt. Beide sind zunächst ausgeschaltet.
- **Persönliche Übungswörter (anfangs aus):** Kontext und Wortschatzarbeit halfen bei Petersen-Brown & Burns (2019, [DOI:10.1037/spq0000294](https://doi.org/10.1037/spq0000294)), gelernte Wörter zu behalten, beanspruchten aber Unterrichtszeit. Die aktualisierte Übersicht zum Wiederholen zeigt gemischte Ergebnisse (Petersen-Brown u. a. 2026, [DOI:10.1037/spq0000702](https://doi.org/10.1037/spq0000702)). Das belegt weder diese App-Oberfläche noch einen optimalen Übungsplan oder automatische Lernstandsentscheidungen. Übt Buchstaben und Laute mit einem Erwachsenen und lest anschließend im Zusammenhang. Die App vergibt keine Punkte, misst keine Zeit und leitet keine Beherrschung ab.
- **Sinngruppen durch Erwachsene (anfangs aus):** Rodgers, D’Agostino, Levin & Rasinski (2025, [DOI:10.1111/1467-9817.70002](https://doi.org/10.1111/1467-9817.70002)) untersuchten zehn englischsprachige Kinder mit Leseschwierigkeiten im Alter von 6–9 Jahren beim angeleiteten Lesetheater. Die Ergebnisse waren deutlicher für Ausdruck und Phrasierung; der Zuwachs an Automatisierung war begrenzt. Allgemeine Verständnisgewinne oder eine Wirkung auf Dänisch/Deutsch und in dieser Oberfläche sind damit nicht belegt. Erwachsene wählen sinnvolle Gruppen und lesen ausdrucksvoll vor. Die Browserstimme folgt der Gruppierung möglicherweise nicht. Es gibt keine automatische Erkennung oder vorgeschriebene Abbaufolge.
- **Schrift:** Spezielle Legasthenie-Schriften verbessern weder Tempo noch Genauigkeit (Metaanalyse: Azzarello u. a. 2026), und Kinder mögen oft gewöhnliche Schriften lieber (Wery & Diliberto 2017). Standard ist deshalb Andika, eine klare, gewöhnliche Schrift; OpenDyslexic lässt sich wählen, wenn das Kind sie mag.
- **Farbige Silben** machten in einer Blickbewegungsstudie keinen Unterschied für das Lesetempo (Häikiö u. a. 2015). Manche schwächeren Leseanfänger lasen einzelne Wörter damit genauer (Lopes & Barrera 2019). Eine separate deutsche Klassenstudie fand einen kleinen Gewinn in der 2. Klasse mit Silbenbögen statt Farben (Dreschinski 2022, eine Dissertation); das belegt keinen Nutzen farbiger Silben. Ein möglicher Nutzen der Farben scheint früh, klein und vor allem bei langen Wörtern zu liegen. Im Dänischen, wo geschriebene und gesprochene Silben oft nicht übereinstimmen, wurden farbige Silben nie untersucht. Eine Übersicht empfiehlt sie nur für manche Kinder und nur im Übergang zum flüssigen Lesen (Brügelmann 2025, ein Bericht, nicht begutachtet). Bindestriche in den Wörtern bremsen das Lesen (Häikiö u. a. 2015). Deshalb sind farbige Silben zu Beginn aus: Ein Erwachsener kann sie unter Leseeinstellungen → Lesehilfen → „Silben“ → „Farbe“ einschalten, und jeder neue Leser startet ohne sie. Geräte, auf denen die App schon benutzt wurde, behalten ihre eigene Einstellung. Eine weitere Wahl pro Leser, „Nur lange Wörter“, markiert Silben (Farben oder Bögen) nur in Wörtern mit drei oder mehr Silben, wo die Hilfe am ehesten wirkt (Brügelmann 2025).
- **Wortteile (Dänisch):** Wer lernt, auf Wortteile zu achten, liest und schreibt lange Wörter besser, auch im Dänischen (Goodwin & Ahn 2010; Arnbak & Elbro 2000; Gellert u. a. 2021). Die Anzeige der Wortteile auf der Seite baut darauf auf, wurde aber selbst nicht untersucht.
- **Vorlesen** hilft Kindern, einen Text zu verstehen, allerdings nur mäßig (Wood u. a. 2018), und Zuhören allein bringt das Lesen nicht bei. Eine Markierung jedes Worts verbesserte das Verstehen in einer kleinen Studie nicht (Keelor u. a. 2023) und half Kindern nicht, neue Wörter zu lernen (Gerbier u. a. 2018). In dieser Studie wurden die Kinder von der Stimme mitgezogen, und die meisten mochten es lieber ohne Markierung, auch wenn die schwächsten Leser sie eher mochten. Das Markieren der Wörter beim Vorlesen ist deshalb eine Einstellung pro Leser, für neue Leser aus; Geräte, auf denen die App schon benutzt wurde, behalten es an.
- **Erst hören, dann selbst lesen:** Denselben Text nach dem Hören noch einmal zu lesen, macht das Lesen flüssiger, vor allem beim geübten Text (Lee & Yoon 2017); in ganzen Klassen ist der Effekt klein (Lauer-Schmaltz u. a. 2014). Neue Seiten zu lesen hilft etwa genauso (Zimmermann u. a. 2021).
- **Wort antippen:** Schwere Wörter beim Lesen auf Wunsch zu hören, half in Trainingsstudien – auch dänischen Schülern, die das Wort erst in Teilen und dann ganz hörten (Olson & Wise 1992; Elbro u. a. 1996). Die App spricht angetippte Wörter standardmäßig einmal; Wort–Silben–Wort ist eine ausdrückliche Wahl pro Leser in allen drei Sprachen. Einzelne geschriebene Silben können anders klingen als im Wort, besonders bei reduzierter dänischer Lautung (Trecca u. a. 2021). Die Studien belegen weder genau diese optionale Abfolge noch die Aussprachequalität der Browserstimmen. Siehe die [Notizen zum Hörtest](docs/research/danish-word-speech.md).
- **Farbiger Hintergrund oder Farbfolien** haben keine nachgewiesene Wirkung über Placebo hinaus (Griffiths u. a. 2016; Suttle u. a. 2018). Die Hintergrundfarbe ist nur eine Frage dessen, was sich angenehm anfühlt.
- **Eine ruhige Leseansicht:** Interaktive Zusatzfunktionen in digitalen Bilderbüchern helfen Kindern nicht, die Geschichte zu verstehen, und Minispiele schaden dem Verstehen (Takacs, Swart & Bus 2015; Bus u. a. 2026). Erwachsenenwerkzeuge in eine getrennte Werkstatt zu verlegen, ist eine daraus abgeleitete Gestaltungsentscheidung; die Studien haben diese Navigation nicht untersucht.
- **Gemeinsam lesen:** Mit offenen Fragen über ein Buch zu sprechen, stärkt den Wortschatz kleiner Kinder (Mol u. a. 2008), vor allem im Alter von 2–3 Jahren; neuere Studien finden kleinere Effekte (Noble u. a. 2019). Die Fragen in Læsehjælper sind deshalb freiwillig und standardmäßig aus.

Quellen:

- Hall u. a. 2023, *Reading Research Quarterly* — [doi:10.1002/rrq.477](https://doi.org/10.1002/rrq.477)
- McArthur u. a. 2018, *Cochrane Database of Systematic Reviews* — [doi:10.1002/14651858.CD009115.pub3](https://doi.org/10.1002/14651858.CD009115.pub3)
- Galuschka u. a. 2014, *PLOS ONE* — [doi:10.1371/journal.pone.0089900](https://doi.org/10.1371/journal.pone.0089900)
- Gellert u. a. 2024, *NyS – Nydanske Sprogstudier* — [doi:10.7146/nys.v1i66.148749](https://doi.org/10.7146/nys.v1i66.148749)
- Seymour u. a. 2003, *British Journal of Psychology* — [doi:10.1348/000712603321661859](https://doi.org/10.1348/000712603321661859)
- Sénéchal & Young 2008, *Review of Educational Research* — [doi:10.3102/0034654308320319](https://doi.org/10.3102/0034654308320319)
- Andersen & Nielsen 2016, *PNAS* — [doi:10.1073/pnas.1607946113](https://doi.org/10.1073/pnas.1607946113)
- McTigue u. a. 2020, *Reading Research Quarterly* — [doi:10.1002/rrq.256](https://doi.org/10.1002/rrq.256)
- Zorzi u. a. 2012, *PNAS* — [doi:10.1073/pnas.1205566109](https://doi.org/10.1073/pnas.1205566109)
- Hakvoort u. a. 2017, *Journal of Experimental Child Psychology* — [doi:10.1016/j.jecp.2017.07.010](https://doi.org/10.1016/j.jecp.2017.07.010)
- Łuniewska u. a. 2022, *Learning and Instruction* — [doi:10.1016/j.learninstruc.2021.101576](https://doi.org/10.1016/j.learninstruc.2021.101576)
- Galliussi u. a. 2020, *Annals of Dyslexia* — [doi:10.1007/s11881-020-00194-x](https://doi.org/10.1007/s11881-020-00194-x)
- Schneps u. a. 2013, *PLOS ONE* — [doi:10.1371/journal.pone.0071161](https://doi.org/10.1371/journal.pone.0071161), [doi:10.1371/journal.pone.0075634](https://doi.org/10.1371/journal.pone.0075634)
- Niklaus u. a. 2023, *CHI* — [doi:10.1145/3544548.3581367](https://doi.org/10.1145/3544548.3581367)
- Azzarello u. a. 2026, *Annals of Dyslexia* — [doi:10.1007/s11881-026-00389-8](https://doi.org/10.1007/s11881-026-00389-8)
- Wery & Diliberto 2017, *Annals of Dyslexia* — [doi:10.1007/s11881-016-0127-1](https://doi.org/10.1007/s11881-016-0127-1)
- Häikiö u. a. 2015, *Journal of Cognitive Psychology* — [doi:10.1080/20445911.2014.982126](https://doi.org/10.1080/20445911.2014.982126)
- Lopes & Barrera 2019, *Estudos de Psicologia (Natal)* — [doi:10.22491/1678-4669.20190035](https://doi.org/10.22491/1678-4669.20190035)
- Dreschinski 2022, Dissertation, PH Heidelberg — [doi:10.46586/SLLD.254](https://doi.org/10.46586/SLLD.254)
- Brügelmann 2025, Bericht auf peDOCS, nicht begutachtet — [doi:10.25656/01:34472](https://doi.org/10.25656/01:34472)
- Goodwin & Ahn 2010, *Annals of Dyslexia* — [doi:10.1007/s11881-010-0041-x](https://doi.org/10.1007/s11881-010-0041-x)
- Arnbak & Elbro 2000, *Scandinavian Journal of Educational Research* — [doi:10.1080/00313830050154485](https://doi.org/10.1080/00313830050154485)
- Gellert u. a. 2021, *Reading Research Quarterly* — [doi:10.1002/rrq.325](https://doi.org/10.1002/rrq.325)
- Wood u. a. 2018, *Journal of Learning Disabilities* — [doi:10.1177/0022219416688170](https://doi.org/10.1177/0022219416688170)
- Keelor u. a. 2023, *Annals of Dyslexia* — [doi:10.1007/s11881-023-00281-9](https://doi.org/10.1007/s11881-023-00281-9)
- Gerbier u. a. 2018, *Computer Speech & Language* — [doi:10.1016/j.csl.2017.07.003](https://doi.org/10.1016/j.csl.2017.07.003)
- Lee & Yoon 2017, *Journal of Learning Disabilities* — [doi:10.1177/0022219415605194](https://doi.org/10.1177/0022219415605194)
- Lauer-Schmaltz u. a. 2014, *Didaktik Deutsch* — [doi:10.25656/01:17152](https://doi.org/10.25656/01:17152)
- Zimmermann u. a. 2021, *Remedial and Special Education* — [doi:10.1177/0741932519855058](https://doi.org/10.1177/0741932519855058)
- Olson & Wise 1992, *Reading and Writing* — [doi:10.1007/BF01027488](https://doi.org/10.1007/BF01027488)
- Elbro u. a. 1996, *Scandinavian Journal of Psychology* — [doi:10.1111/j.1467-9450.1996.tb00647.x](https://doi.org/10.1111/j.1467-9450.1996.tb00647.x)
- Trecca u. a. 2021, *Language Learning* — [doi:10.1111/lang.12450](https://doi.org/10.1111/lang.12450)
- Griffiths u. a. 2016, *Ophthalmic & Physiological Optics* — [doi:10.1111/opo.12316](https://doi.org/10.1111/opo.12316)
- Suttle u. a. 2018, *Clinical and Experimental Optometry* — [doi:10.1111/cxo.12676](https://doi.org/10.1111/cxo.12676)
- Takacs, Swart & Bus 2015, *Review of Educational Research* — [doi:10.3102/0034654314566989](https://doi.org/10.3102/0034654314566989)
- Bus u. a. 2026, *Early Education and Development* — [doi:10.1080/10409289.2025.2571978](https://doi.org/10.1080/10409289.2025.2571978)
- Mol u. a. 2008, *Early Education and Development* — [doi:10.1080/10409280701838603](https://doi.org/10.1080/10409280701838603)
- Noble u. a. 2019, *Educational Research Review* — [doi:10.1016/j.edurev.2019.100290](https://doi.org/10.1016/j.edurev.2019.100290)

## Bekannte Grenzen

- Wortteile beruhen auf einer Wortliste und einfachen Regeln: Wörter, die nicht in der Liste stehen, bleiben ganz, und mehrdeutige Wörter (z. B. „anden“) werden nicht zerlegt. Bisher nur Dänisch.
- Wörter außerhalb der Korrekturlisten verwenden weiterhin Muster für die Worttrennung am Zeilenende. Diese können Silben aus einzelnen Buchstaben auslassen oder zum Lesen ungeeignete Grenzen wählen. Schriftliche Gruppen sind keine Lautschrift, insbesondere im Dänischen; die Aussprache kann variieren. Prüfe den Text und korrigiere Grenzen mit `·`. Manuelle Korrekturen bleiben im Buch auf dem Gerät und werden nicht gesammelt oder hochgeladen.
- Text auf Illustrationen oder in Zierschriften wird weniger zuverlässig erkannt.
- Nur die alten Buchstaben werden entfernt: Papier oder Bild darunter werden aus der Umgebung ergänzt (Inpainting), sodass ungleichmäßiges Licht und die Papierstruktur erhalten bleiben. Steht die Schrift auf einer Illustration, bekommt der neue Text einen weichen, hellen Schein. Feine, regelmäßige Muster können dort, wo der Text stand, etwas verwischt aussehen.
- Auf der Buchseite gelten Schriftgröße und Abstände, soweit Platz ist: zuerst die Größe, dann so viel Abstand, wie passt. Ist für die gewählte Größe kein Platz, sagen es die Einstellungen; für richtig große Schrift ist die Ansicht „Nur Text“ besser.
- Die Seitenerkennung ist vorsichtig: Fotografiere eine Seite in der Bildmitte mit mindestens drei sichtbaren Rändern. Ein Rahmen wird nur vorgeschlagen, wenn die Seitenränder deutlich zu sehen sind; ist der Falz schwach oder die Kante eines Bildes genauso deutlich, setze die Ecken selbst. Prüfe den Rahmen immer vor dem Bestätigen: Er kann einen schmalen Streifen der Seite abschneiden oder einen Streifen der Seite daneben oder darunter mitnehmen.
- Die automatische Wölbung folgt den sichtbaren Seitenrändern. Ein verdeckter oder abgeschnittener Rand liefert keine Information über die Wölbung; innere Knicke und komplizierte Verformungen können weiterhin manuelles Nachziehen der Kantenmittelpunkte erfordern.
- Dasselbe Buch kann in mehreren Tabs offen sein, und lesen kannst du in allen. Der erste Tab, der eine Änderung speichert, gewinnt: Kommst du in einem anderen in die Werkstatt zurück oder änderst dort etwas, hält dieser Tab an, speichert nichts über die neuere Fassung, zeigt dir das Getippte zum Kopieren und bietet an, die neueste Fassung zu laden. Fotos und andere Änderungen, die dort nicht gespeichert wurden, musst du noch einmal machen.
- Lade nach einem Update der App bereits offene Tabs neu. Eine ältere Version der App, die in einem anderen Tab noch läuft, hält sich nicht an diese Regel und kann neuere Änderungen überschreiben.

Die Wortkorrekturen unterscheiden Lesesilben von erlaubten Trennstellen am Zeilenende: Grundlage sind die [Hinweise des Dänischen Sprachrats](https://sproget.dk/typiske-problemer/orddeling/), das [amtliche deutsche Regelwerk, §84](https://www.rechtschreibrat.com/DOX/RfdR_Amtliches-Regelwerk_2024.pdf) und die [IES-Hinweise zu englischen Silbentypen](https://ies.ed.gov/use-work/resource-library/resource/other-resource/supporting-your-childs-reading-home). Die Listen werden im Projekt gepflegt; für diese Korrekturen wird kein externes Wörterbuch mitgeliefert.

## Roadmap

Die Roadmap ist in Epics und Stories gegliedert (siehe [CONTRIBUTING.md](CONTRIBUTING.md)). [ROADMAP.md](ROADMAP.md) zeigt alle offenen Issues in der geplanten Reihenfolge (Now, Next, Later, Ideas, auf Englisch); was geplant ist, trägt das [Label `roadmap`](https://github.com/eikrad/laesehjaelper/issues?q=is%3Aissue%20is%3Aopen%20label%3Aroadmap). Ideen und Fehler bitte als [Issue](https://github.com/eikrad/laesehjaelper/issues/new) melden. Wer beitragen möchte: siehe [CONTRIBUTING.md](CONTRIBUTING.md).

## Haftungsausschluss

Læsehjælper ist ein kostenloses Hobbyprojekt und kein fertiges Produkt. Texterkennung und Silbentrennung machen Fehler; prüfe den Text deshalb immer, bevor ein Kind ihn liest. Die App ersetzt keinen Unterricht, keine Leseförderung und keine Diagnostik bei Legasthenie.

Fotos und Bücher werden nur auf dem eigenen Gerät verarbeitet und gespeichert. Bücher sind urheberrechtlich geschützt: Nutze Læsehjælper nur für Bücher, auf die du selbst Zugriff hast, und nur privat, und gib umgewandelte Bücher nicht weiter, außer du hast die Rechte dazu.

Die Software wird so bereitgestellt, wie sie ist, ohne jede Gewährleistung.

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Komponenten von Dritten haben eigene Lizenzen, siehe [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Die vollständigen Lizenz- und Copyright-Texte für Schriften und PDF-Komponenten liegen in [`licenses/`](licenses/). Die App enthält die auch offline lesbare Seite „Lizenzen und Schriften“, verlinkt im Infobereich der Startseite.
