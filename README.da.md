# Læsehjælper

[![CI](https://github.com/eikrad/laesehjaelper/actions/workflows/ci.yml/badge.svg)](https://github.com/eikrad/laesehjaelper/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

*[English](README.md) · [Deutsch](README.de.md)*

Gør fotograferede sider fra børnebøger lettere at læse. Teksten bliver genkendt med OCR og erstattet direkte på siden, så billederne bliver, hvor de er, men teksten står i en letlæselig skrift med farvede stavelser eller stavelsesbuer. Alternativt kan teksten vises alene, stor og med god luft. Lavet til børn, der er ved at lære at læse, og til læsere med ordblindhed. Understøtter danske, tyske og engelske bøger.

Alt kører lokalt i browseren. Ingen billeder bliver uploadet.

**Prøv den:** https://eikrad.github.io/laesehjaelper/

## Sådan virker det

1. Fotografér siderne, eller vælg gemte billeder, og beskær dem ét ad gangen.
2. Tjek hver side: Sammenlign fotoet med den genkendte tekst, og tryk på „Ser rigtigt ud – næste“. Den første side åbner lige efter det sidste foto.
3. Giv bogen en titel, eller spring den over, og tryk på „Færdig – læs“. Bogen åbner på side 1.

Du kan stoppe når som helst. Værkstedet viser, hvor mange sider der ikke er tjekket endnu, og „Fortsæt med at tjekke“ går videre med dem.

## Funktioner

- To visninger: bogens side med ny skrift på den oprindelige plads, eller kun teksten
- Brugerflade på dansk, tysk eller engelsk. Ved første start bruger appen enhedens sprog (dansk, hvis enheden ikke bruger et af de tre); et sprog valgt under DA / DE / EN gemmes og bliver ved. Bogens sprog er en separat indstilling: vælg det på startsiden („Bogen er på …“), før du fotograferer; når der er bøger på reolen, findes det samme valg under „Ny bog“. Ved første start er det også enhedens sprog; derefter bliver det som valgt og ændrer sig aldrig med appens sprog. Det første billede i en ny bog viser også bogens sprog („Bogens sprog · Dansk“): Med „Skift“ vælger du et andet, før teksten genkendes, for alle billeder i det udvalg, og den næste nye bog starter med det. Bruger du billedet, som det er, beholdes sproget uden et ekstra tryk; annullerer du, oprettes ingen bog, og det tidligere valg bliver. Hver bog beholder sit eget sprog: Billeder, der tilføjes senere, læses på bogens sprog, og eksempelsiden bruger bogens sprog.
- Tekstgenkendelse (dansk, tysk, engelsk) med [PP-OCR](https://github.com/PaddlePaddle/PaddleOCR). Den lavede under en tredjedel så mange ordfejl som Tesseract på vores testfotos fra fire danske bøger, som den også er indstillet med; rigtige tyske og engelske bøger er endnu ikke afprøvet. Den kører på enheden, henter ca. 14 MB fra appens egen adresse til den første side og virker derefter uden net, hvis der er plads til filerne; efter en opdatering af appen kan den have brug for nettet igen
- Den ældre tekstgenkendelse med [Tesseract.js](https://github.com/naptha/tesseract.js) bruges i browsere fra før 2023 (før Safari 16.4), og når den nye ikke virker; det siger appen så. Til voksne → Læseindstillinger → App og oplysninger → „Ny tekstgenkendelse“ skifter tilbage til den
- Stavelsesdeling baseret på de danske, tyske og engelske TeX-orddelingsmønstre ([hyphen](https://github.com/ytiurin/hyphen))
- Stavelser i skiftende farver (blå/rød, farverne kan vælges frit), som buer eller begge dele
- Orddele (dansk): sammensatte ord deles i kendte dele, og bøjningsendelser vises dæmpet (f.eks. sommer|fugl|ene)
- Skrifttyper: Andika (standard), OpenDyslexic, Atkinson Hyperlegible, Lexend, Verdana
- Justerbar skriftstørrelse, bogstavafstand, linjeafstand og baggrundsfarve
- Korte linjer med 2–3 ord i tekstvisningen (kan vælges)
- Valgfri linjehjælp har en billedknap direkte under siden. Vælg „Læselineal“ eller „Én linje“ under Til voksne → Læseindstillinger → Læsehjælp: „Læselineal“ toner resten af siden svagt ud bag et lyst slør og lader den aktuelle linje stå klart; „Én linje“ ombryder teksten med større skrift og viser én linje ad gangen. Begge virker på bogsiden og i tekstvisningen, følger oplæsningen og starter slået fra for hver læser. Hurtigknappen gendanner den valgte hjælp og bevarer linjen, når hjælpen slås fra og til på samme side. Brug pilene eller tasterne ↑/↓, stryg lodret over linjetælleren, eller tryk på et ord for at vælge linjen og høre ordet.
- Valgfri “Øv ord fra bogen” under Til voksne → Læseindstillinger → Læsning sammen og øvelse lader hver læser gemme udvalgte ord fra en bog. „Mine øveord“ er så et ikon med to kort i læsebjælken. Prøv ét ord, hør hele ordet, vis sætningen og gå tilbage til siden. En voksen kan beholde kendte ord eller fjerne dem. Ret først tekstgenkendelsesfejl. Ændrede eller slettede sider gør gamle kontekstlinks utilgængelige. Ordene bliver på enheden, særskilt for hver læser og bog, og følger ikke med i EPUB-eksport.
- I bogværkstedet kan en voksen vælge naturlige ordgrupper og se en forhåndsvisning med “Markér læsegrupper”. Gem åbner tekstvisning; barnet kan vise eller skjule mærker med et ikon i læsebjælken, som er markeret, så længe de vises. De starter slået fra for hver læser. Mærker vælger normale linjer; korte linjer skjuler dem. Tekstrettelser gør gamle skel utilgængelige. EPUB gemmer markeringerne til genimport i appen; de eksporterede sider viser ikke mærkerne.
- Flere læsere: hvert barn har sine egne indstillinger for skrift, afstand, stavelser og oplæsning
- Læs sammen: et par åbne spørgsmål til den voksne for hver side, også egne spørgsmål, bag en taleboble-knap i bjælken nederst (kan slås til)
- „Bog ⋯“ → „Gode råd til fælles læsning“ i bogværkstedet åbner fem korte råd til den voksne i et lille vindue. De virker offline.
- Tryk på et ord og hør det én gang. Under Til voksne → Læseindstillinger → Oplæsning → “Når du trykker på et ord” kan hver læser vælge helt ord → langsomme enkelte stavelser → helt ord, også på dansk. Ord med én del læses én gang i begge tilstande. Nye og tidligere læsere uden et gemt valg starter med ét helt ord.
- Få hele siden læst op med markering af hvert ord, langsomt eller normalt; bagefter er det barnets tur („Hør igen“)
- Indstilling „Bindestreger i bogen“: til læsebøger, der selv deler ord i stavelser med bindestreg eller prik („sko-le“, „sko·le“); tegn, som tekstgenkendelsen overser, bliver fundet i fotoet
- Skæve fotos bliver rettet op, og „tekst“, som tekstgenkendelsen finder i tegningerne, bliver sorteret fra
- „Bog ⋯“ → „Genkend hele bogen igen“ i værkstedet viser på forhånd, hvilke sider der behandles, beskyttes, mangler originalfoto eller allerede er i gang. Manuelle tekstrettelser, tekstplaceringer, læsegrupper og udeladte OCR-områder beskyttes som standard; det gælder også ældre eller importerede sider uden sikker redigeringshistorik. Vælg dem udtrykkeligt til for at erstatte rettelser og placeringer. Automatisk sidegenfinding bruger de gemte originalfotos; uden den bevares beskæringen. Findes ingen side, beholdes den tidligere beskæring; en ny beskæring fjerner udeladte områder. Handlingen viser fremdrift og resultater for hver side, og stop afslutter den aktuelle side. Fejl, sletning eller nye redigeringer overskriver ikke eksisterende indhold. Rækkefølge, sidelinks, sprog og egne spørgsmål bevares. Alt foregår på enheden.
- Hver side læses fire gange (som den er og med udlignet baggrund i tre størrelser), og læsningerne samles, så også tekst på farvede billeder bliver fundet, og resultatet afhænger mindre af, hvordan siden er beskåret
- Tjek hver side: „Tjek teksten“ i værkstedet viser fotoet og den genkendte tekst sammen, over hinanden eller side om side fra 840 px. Ret teksten, og tryk på „Ser rigtigt ud – næste“ for at gå gennem bogen i rækkefølge; sidelisten viser, hvilke sider der er tjekket. En side, der stadig venter på sin tekst, kan springes over, og „Beskær igen“ begynder forfra med fotoet. Efter nye fotos fører appen gennem de nye sider og slutter med bogens titel; fotos, der tilføjes undervejs, kommer med blandt de sider, der mangler; „Fortsæt med at tjekke“ i værkstedet fører gennem alle sider, der ikke er tjekket endnu. Tjekkede sider forbliver tjekket i appens EPUB-eksport. Genkendes en side igen, skal den tjekkes på ny; det skal den ikke, når teksten rettes.
- Ret den genkendte tekst; sæt selv stavelsesgrænser med `·` (f.eks. `hun·den`)
- Kontrollerede rettelser til læseord supplerer orddelingsmønstrene: f.eks. `hun·den`, `O·ma` og `ap·ple`. De små lister dækker almindelige danske, tyske og engelske ord og bevarer den oprindelige stavning samt store og små bogstaver.
- Flyt tekstfelter på bogens side med fingeren, eller ændr deres størrelse („Side ⋯“ → „Flyt tekstfelter“), f.eks. hvis den nye tekst går ind i et billede. Felter, hvis størrelse ændres manuelt, tilpasses uafhængigt af andre afsnit op til den valgte skriftstørrelse. En trang fodnote holder derfor ikke en forstørret taleboble lille. Flytning uden størrelsesændring bevarer den automatiske tilpasning.
- Under “Side ⋯” → “Udelad områder fra tekstgenkendelsen” kan du tegne firkanter eller indtaste procentgrænser for f.eks. fodnoter. Gem for at genkende siden igen; det erstatter manuelle tekstrettelser. Områderne gemmes med siden og bevares ved app-EPUB-eksport/import. Ny beskæring eller et nyt foto nulstiller dem. Originalfotoet bevares, og områderne kommer ikke med i læseteksten.
- Overskrifter forbliver større end brødteksten, og fed skrift bliver fundet og vist med fed (kan rettes med `*ord*`)
- Læsetilstand bevarer siden, sidepilene og læsehjælpen, mens klargøring og indstillinger skjules. På tablets og computere fylder den hele skærmen uden browserens bjælker (Fullscreen API), og forlader man fuld skærm med systemets bevægelse, slutter læsetilstanden også. På iPhone og i den installerede app er læsetilstanden som før
- Vis den oprindelige tekst med ét tryk for at finde fejl i genkendelsen
- Bogreolen først: gemte bøger åbnes via store forsider med kun titlen nedenunder. En smal bjælke på forsiden viser, hvor i bogen den side ligger, der sidst blev bladret til; dér åbner bogen igen, og det ændrer ikke noget bare at åbne et link til en side. Bjælken viser et sted, ikke hvad der er læst, og en bog med én side har ingen. Skærmlæsere læser antallet af sider og „Fortsæt på side …“ op. Det sidste felt, „Ny bog“, spørger om bogens sprog, og hvor billederne kommer fra. Det, de voksne skal bruge, står i én rolig række under forsiderne: „Prøv et eksempel“, „Hvordan virker det?“ (introduktionen, når man har brug for den), appens sprog, åbning af en e-bog, installation og „Om Læsehjælper“. Uden bøger er bogreolen selv introduktionen: én sætning om, hvad der sker med en side, et selvlavet eksempel på en side, som den læses som standard, „Prøv et eksempel“ (du behøver ingen bog) og „Fotografér en side“ side om side samt en besked om, at billeder og bøger bliver på denne enhed. Appens sprog og åbning af en e-bog fra Læsehjælper ligger under den, under „Andre muligheder“. Bøger, rækkefølge og læsestatus bliver på enheden.
- Eksemplet er en kort, selvlavet side med en tegning på bogens sprog, som allerede er genkendt. Den åbner derfor straks i den rigtige læsevisning, uden foto og uden at vente på tekstgenkendelse. Under overskriften skifter „Sammenlign“ mellem „Foto af bogen“ og „Læsevisning“, én ad gangen. „Prøv farvede stavelser“ viser den valgfri hjælp på den samme side og fjerner den igen; den vises kun i eksemplet og ændrer aldrig de gemte læseindstillinger (se „Hvad siger forskningen?“). „Fotografér din egen side“ starter familiens første bog, og „Tilbage til bogreolen“ forlader eksemplet. Eksemplet optager aldrig en plads på bogreolen og kan altid åbnes igen.
- Den samme bog kan læses i flere faner. Når den er blevet ændret i en af dem, siger de andre det, når en voksen vender tilbage til værkstedet eller vil tilføje billeder, beskære, markere noget eller genkende hele bogen igen. De viser tekst, der ikke blev gemt, så den kan kopieres, og henter den nyeste udgave. I en fane, der kun bruges til at læse, kan man læse videre.
- Et billede, der ikke kan gøres klar til at blive gemt, f.eks. fordi enheden mangler hukommelse, erstatter ikke siden på enheden. Appen nævner siden, og „Gem igen“ prøver en gang til. Kan billedet uden den trykte tekst ikke laves, når det samme foto genkendes igen, beholder siden sin tidligere tekst og sit billede.
- Fotografering: „Fotografér en side“ åbner enhedens kamera direkte; „Vælg gemte fotos“ lige nedenunder vælger et eller flere gemte fotos på én gang. Når der er bøger på reolen, spørger „Ny bog“ først: „Tag et foto“ eller „Vælg gemte fotos“. I værkstedet spørger „+“ efter miniaturerne („Tilføj sider“), „Indsæt side før“, „Indsæt side efter“ og „Erstat foto“ om det samme. Et separat kameravalg er nødvendigt, fordi Chrome på Android 14 og nyere åbner sin fotovælger uden kamera, når der kun kan vælges billeder.
- Læsning og klargøring af bøger har hver sin visning. Læsning viser hele bogsiden over én kompakt bjælke med oplæsning og linjehjælp med et billede mellem store, runde knapper til at bladre; på tablets på langs og computere sidder de ved skærmens kanter ved siden af siden, hvor tommelfingrene hviler. Efter sidste side kommer en rolig afslutning på bogen med valget mellem at gå tilbage til bøgerne eller læse den igen fra starten. Aa indeholder skriftstørrelse og visning samt relevante valg for tekstvisningen. Øverst står bogens titel og et tydeligt sidetal. „Til voksne“ er et diskret ikon i hjørnet, en voksen med et barn, og den eneste vej til voksenområdet under læsningen. Menuen starter med „Læsehjælp“, som åbner læseindstillingerne ved hjælpemidlerne, fx farvede stavelser, og siger, hvem en ændring gælder for: med en navngiven læser („Læser: Emma“) er visning, originalsiden, læs sammen, forældresikring, forsøget med ny tekstgenkendelse og appens sprog fælles for alle læsere, mens alt andet gælder kun for den læser; med den ene læser, appen selv har oprettet, gælder ændringer for alle bøger, der læses med disse indstillinger. Derunder kommer alle læseindstillinger og, samlet under „Denne bog“, „Ret denne side“ og „Rediger bog“; bogens sprog og trykte stavelsesbindestreger vælges i værkstedet („Bog ⋯“ → „Bogens indstillinger“). Tilbage fører gennem læsning til bogreolen, og sidelinks virker efter genindlæsning.
- Bogværkstedet har én linje øverst: „Tilbage til læsning“, den redigerbare bogtitel og „Bog ⋯“ med eksport, genkendelse af hele bogen, indstillinger, læseråd og Slet bogen. Den valgte side har én primær handling, „Tjek teksten“, og en „Side ⋯“-menu med sidens værktøjer. Værkstedet åbner med den færdige side; „Tjek teksten“ viser fotoet og teksten i stedet, og „Tilbage til bogen“ fører tilbage. Sidebilleder viser sidetal og status (f.eks. „Klar“ eller „Tjekket“) uden knapper på hvert billede. Under 840 px ligger de i en kompakt vandret stribe; på bredere skærme står listen ved siden af den valgte side. Over siderne står, hvor mange der ikke er tjekket endnu. Menuerne virker med berøring, mus og tastatur. „Tilbage til læsning“ vender tilbage til den valgte side; „Til voksne“ → „Ret denne side“ fra læsningen åbner fotoet med teksten, klar til at skrive i.
- En forældresikring kræver, at ikonet „Til voksne“ holdes nede i to sekunder, og viser fremskridtet i en bjælke under det. Det virker med berøring, mus, Enter og mellemrum. Et kort tryk forklarer det; den, der ikke kan holde en knap nede, vælger „Jeg kan ikke holde den nede“ og bekræfter med „Åbn“ uden tidsgrænse. Sikringen er slået til ved nye installationer og kan slås fra under Til voksne → Læseindstillinger → App og oplysninger; enheder, der har brugt appen før, beholder deres valg. Det forebygger utilsigtede tryk og er ikke en sikkerhedslås.
- Beskæring: foreslår automatisk hjørner og buede kanter ud fra omridset af en side i midten af fotoet og retter den op, også når én kant går ud af billedet. Hjørner og buede kanter kan justeres; manuelle rettelser har forrang for automatikken og gemmes til næste beskæring. „Annuller“ (eller Escape) springer et foto over uden at lave en side; med flere fotos hedder knappen „Spring billedet over“, og det næste foto åbner. Annulleres en ny beskæring eller et nyt foto, forbliver siden som den var, og annulleres det eneste foto til en ny bog, vender appen tilbage til bogreolen uden en tom bog.
- Vælg en side i værkstedet, og brug „Side ⋯“ → „Flyt mod starten“ eller „Flyt mod slutningen“ til at ændre rækkefølgen. „Indsæt side før“ og „Indsæt side efter“ tilføjer manglende fotos på den valgte plads, også flere fotos i den valgte rækkefølge. „Erstat foto“ bevarer sidens plads og link; det nye foto og den genkendte tekst erstatter først det gamle indhold, når du godkender beskæringen. Erstatningstrinnet forklarer, at manuelle tekstrettelser slettes, før kameraet eller fotovælgeren åbnes. „Side ⋯“ → „Slet side“ sletter den valgte side; „Siden er slettet“ tilbyder „Fortryd“ i 10 sekunder, også efter genindlæsning, og sætter siden tilbage på sin plads med foto, tekst og rettelser. Kun den seneste sletning kan fortrydes. En bogs eneste side kan ikke slettes; slet i stedet bogen („Bog ⋯“ → „Slet bogen“), som beder dig trykke igen.
- E-bog: gem en bog som EPUB 3 (faste sider, kan åbnes i alle læse-apps) og hent den ind igen uden tab
- PDF: „Bog ⋯“ → „Gem som PDF“ i bogværkstedet henter en bog, der kan udskrives, med samme sidelayout som EPUB, inklusive billeder, stavelsesfarver og buer. Skrifterne er indlejret, og teksten kan markeres. Siderne beholder fotoets proportioner; vælg „Tilpas til side“ ved udskrivning på A4. Eksporten sker på enheden og virker også offline: er den valgte skrift ikke tilgængelig, bruger PDF-filen den medfølgende OpenDyslexic og giver besked om det.
- Kan installeres som app og bruges offline
- Skærmen forbliver tændt, mens en bog er åben, så den ikke bliver mørk midt på en side; efter 10 minutter uden berøring eller oplæsning må den slukke igen (i browsere med Screen Wake Lock API)

## Udvikling

```bash
npm install
npm run build       # bygger dist/
npm run typecheck   # TypeScript (strict)
npm run lint        # Biome for TypeScript
npm test            # unit-tests (Vitest)
npm run test:e2e    # end-to-end-tests i Chromium (Playwright)
```

CI (`.github/workflows/ci.yml`) kører lint, typecheck, unit-tests, build og end-to-end-tests ved hvert push og pull request. Kun når alt er grønt, bliver `main` udgivet på GitHub Pages.

## Opbygning

Projektet er skrevet i TypeScript (strict).

- `src/index.html`: sidens HTML og CSS
- `src/app.ts`: app-logik (brugerflade, tekstgenkendelse, bogreol)
- `src/layout.ts`: gør det rå OCR-resultat til rene tekstlinjer og afsnit med position (sorterer støj fra tegninger fra)
- `src/ppocr/`: tekstgenkendelsen med PP-OCR og ONNX Runtime (dens worker, filer og danske rettelser)
- `src/pagedetect.ts`: finder siden på fotoet og retter den op (OpenCV), også buede sider
- `src/pagecurve.ts`: tilpasser glatte kantkurver til det fundne omrids
- `src/page-check.ts`: sidernes status, vejen gennem en bog, der tjekkes, og hvilke tryk der tæller
- `src/silben.ts`: stavelsesdeling (dansk, tysk, engelsk)
- `src/syllable-words.ts`: kontrollerede rettelser til læseordenes stavelsesgrænser
- `src/guide.ts`, `src/guide-view.ts`: tekstens synlige linjer og den valgfri linjehjælp
- `src/db.ts`: lagring af bøger på enheden (IndexedDB)
- `src/epub.ts`: eksport og import af EPUB
- `src/pdf.ts`, `src/pdf-layout.ts`: PDF-oprettelse og opmåling af eksportens tekstlayout
- `src/prep.ts`: billedforberedelse til tekstgenkendelse (udligning af baggrund)
- `src/sw.ts`: service worker (offline, installation)
- `src/types.ts`: fælles typer
- `build.ts`: bygger `dist/` med esbuild og kopierer Tesseract-, OpenCV- og sprogfiler; `build-ppocr.ts` kontrollerer og kopierer filerne til PP-OCR
- `tests/`: unit-tests, end-to-end-tests og selvlavede testsider
- `docs/research/`: litteraturgennemgangene bag „Hvad siger forskningen?“ (på engelsk)

## Hvad siger forskningen?

Læsehjælper er et læseværktøj, ikke en behandling. Indstillingerne bygger på det, undersøgelser af børn, der lærer at læse, og af ordblinde børn viser. De fulde litteraturgennemgange med alle kilder (på engelsk) ligger i [docs/research](docs/research/README.md).

**Det, der hjælper mest, er ikke en indstilling på skærmen.**

- **Undervisning:** Systematisk, tidlig undervisning i bogstaver, lyde og lydering er den bedst dokumenterede hjælp ved ordblindhed. Effekterne er moderate og størst i de første skoleår og ved flere timer (Hall m.fl. 2023; McArthur m.fl. 2018; Galuschka m.fl. 2014). I et dansk forsøg faldt andelen af risikobørn, der næsten ikke kunne læse ved slutningen af 1. klasse, fra 37 % til 15 % med undervisning i små grupper (Gellert m.fl. 2024). Læsehjælper erstatter ikke denne undervisning. Dansk er et af de sprog, hvor det tager længst tid at lære at læse sikkert (Seymour m.fl. 2003).
- **Øvelse sammen med en voksen:** Forældre hjælper mest, når de lytter, mens barnet læser, og hjælper med konkrete færdigheder – mere end når de kun læser højt for barnet (Sénéchal & Young 2008). I et dansk forsøg med 1.587 elever i 2. klasse forbedrede nogle få bøger og enkle råd læsningen: ros indsatsen, tal om historien, og ret ikke hver lille fejl (Andersen & Nielsen 2016). Læseapps virker langt bedre, når en voksen er med (McTigue m.fl. 2020).

De valgfrie råd i værkstedet bygger på Andersen & Nielsen (2016) og Sénéchal & Young (2008), som er citeret nedenfor. Det danske forsøg afprøvede bøger og forældreråd sammen, ikke denne vejledning i appen.

**Indstillingerne hjælper mindre og ikke alle børn:**

- **Afstand:** Mere afstand mellem bogstaverne giver færre læsefejl hos nogle børn, men undersøgelserne er uenige, mange finder ingen forskel i tempo, og effekten gælder ikke kun ordblinde (Zorzi m.fl. 2012; Hakvoort m.fl. 2017; Łuniewska m.fl. 2022). Mere bogstavafstand uden mere ordafstand gør læsningen langsommere (Galliussi m.fl. 2020); derfor øger Læsehjælper ordafstanden automatisk.
- **Korte linjer** hjælper nogle ordblinde læsere, især dem med svag visuel opmærksomhed; andre læser bedre med almindelige linjer. Undersøgelserne testede teenagere, ikke små børn (Schneps m.fl. 2013).
- **Linjehjælp:** I en undersøgelse af 177 voksne gav nogle digitale linealer højere læsehastighed uden bedre forståelse (Niklaus m.fl. 2023). Det dokumenterer ikke en fordel ved vores maske eller enkeltlinjevisning for små børn. Begge starter slået fra.
- **Personlige øveord (starter slået fra):** Tilføjelse af kontekst og ordforråd hjalp med at fastholde indlærte ord hos Petersen-Brown & Burns (2019, [DOI:10.1037/spq0000294](https://doi.org/10.1037/spq0000294)), men krævede også undervisningstid. Den opdaterede oversigt over genøvelse viser blandede resultater (Petersen-Brown m.fl. 2026, [DOI:10.1037/spq0000702](https://doi.org/10.1037/spq0000702)). Studierne dokumenterer ikke denne brugerflade, en optimal øveplan eller automatisk vurdering af mestring. Øv bogstaver og lyde med en voksen, og læs derefter igen i sammenhæng. Appen giver hverken point, tidtagning eller automatiske vurderinger.
- **Læsegrupper valgt af en voksen (starter slået fra):** Rodgers, D’Agostino, Levin & Rasinski (2025, [DOI:10.1111/1467-9817.70002](https://doi.org/10.1111/1467-9817.70002)) undersøgte ti engelsktalende børn på 6–9 år med læsevanskeligheder i læseteater med voksenstøtte. Resultaterne var tydeligere for indlevelse og frasering; fremgangen i automatisering var begrænset. Det dokumenterer ikke generelle forståelsesgevinster eller effekten på dansk/tysk eller i denne brugerflade. En voksen vælger meningsfulde grupper og læser udtryksfuldt som model. Browserens oplæsning følger måske ikke grupperne. Appen opdeler ikke automatisk og kræver ikke en bestemt nedtrapning.
- **Skrifttype:** Særlige ordblindeskrifter forbedrer hverken læsetempo eller sikkerhed (metaanalyse: Azzarello m.fl. 2026), og børn foretrækker ofte almindelige skrifter (Wery & Diliberto 2017). Standard er derfor Andika, en almindelig, tydelig skrift; OpenDyslexic kan vælges, hvis barnet kan lide den.
- **Farvede stavelser** gjorde ingen forskel for læsetempoet i en eye-tracking-undersøgelse (Häikiö m.fl. 2015). Nogle svage begyndere læste enkeltord mere sikkert med dem (Lopes & Barrera 2019). En separat tysk klasseundersøgelse fandt en lille gevinst i 2. klasse med stavelsesbuer, ikke farver (Dreschinski 2022, en ph.d.-afhandling); det dokumenterer ikke en gevinst ved farvede stavelser. En eventuel gevinst ved farver ser ud til at være tidlig, lille og mest ved lange ord. Farvede stavelser er aldrig afprøvet på dansk, hvor skrevne og udtalte stavelser ofte er forskellige. En gennemgang anbefaler dem kun til nogle børn og kun i overgangen til flydende læsning (Brügelmann 2025, en rapport, ikke fagfællebedømt). Bindestreger i ordene gør læsningen langsommere (Häikiö m.fl. 2015). Derfor starter farvede stavelser slået fra: en voksen kan slå dem til under Læseindstillinger → Læsehjælp → „Stavelser“ → „Farve“, og hver ny læser starter uden dem. Enheder, der har brugt appen før, beholder deres eget valg. Et ekstra valg pr. læser, „Kun lange ord“, markerer kun stavelser (farver eller buer) i ord med tre eller flere stavelser, hvor hjælpen ser ud til at virke bedst (Brügelmann 2025).
- **Orddele (dansk):** Undervisning i orddele hjælper børn med at læse og stave lange ord, også på dansk (Goodwin & Ahn 2010; Arnbak & Elbro 2000; Gellert m.fl. 2021). Visningen af orddele på siden bygger på det, men er ikke selv afprøvet.
- **Oplæsning** hjælper børn med at forstå en tekst, men effekten er beskeden (Wood m.fl. 2018), og at lytte alene lærer ikke barnet at læse. Markering af hvert ord gav ikke bedre forståelse i en lille undersøgelse (Keelor m.fl. 2023) og hjalp ikke børn med at lære nye ord (Gerbier m.fl. 2018). I den undersøgelse blev børnene trukket med af stemmen, og de fleste foretrak ingen markering, selv om de svageste læsere var mere glade for den. Markering af ordene under oplæsning er derfor en indstilling pr. læser, slået fra for nye læsere; enheder, der har brugt appen før, beholder den slået til.
- **Lyt først, læs så selv:** At læse den samme tekst igen efter at have hørt den gør læsningen mere flydende, mest på den øvede tekst (Lee & Yoon 2017); i hele klasser er effekten lille (Lauer-Schmaltz m.fl. 2014). At læse nye sider hjælper omtrent lige så meget (Zimmermann m.fl. 2021).
- **Tryk på et ord:** At kunne høre svære ord, mens barnet læser, hjalp i træningsundersøgelser – også danske elever, der hørte ordet i dele og derefter helt (Olson & Wise 1992; Elbro m.fl. 1996). Appen læser et valgt ord én gang som standard; ord–stavelser–ord er et aktivt valg pr. læser på alle tre sprog. Enkelte skrevne stavelser kan lyde anderledes end i ordet, især i reduceret dansk tale (Trecca m.fl. 2021). Studierne dokumenterer ikke netop denne valgfrie rækkefølge eller browserstemmernes udtale. Se [noterne til høreprøven](docs/research/danish-word-speech.md).
- **Farvet baggrund eller farvede filtre** har ingen påvist effekt ud over placebo (Griffiths m.fl. 2016; Suttle m.fl. 2018). Baggrundsfarven er kun et spørgsmål om, hvad der føles rart.
- **En rolig læseskærm:** Interaktive ekstrafunktioner i digitale billedbøger hjælper ikke børn med at forstå historien, og minispil skader forståelsen (Takacs, Swart & Bus 2015; Bus m.fl. 2026). At samle voksenværktøjer i et separat værksted er et designvalg inspireret af den forskning; undersøgelserne afprøvede ikke denne navigation.
- **Læs sammen:** At tale om en bog med åbne spørgsmål styrker små børns ordforråd (Mol m.fl. 2008), men mest i 2–3-årsalderen, og senere undersøgelser finder mindre effekter (Noble m.fl. 2019). Spørgsmålene i Læsehjælper er derfor valgfrie og slået fra som standard.

Kilder:

- Hall m.fl. 2023, *Reading Research Quarterly* — [doi:10.1002/rrq.477](https://doi.org/10.1002/rrq.477)
- McArthur m.fl. 2018, *Cochrane Database of Systematic Reviews* — [doi:10.1002/14651858.CD009115.pub3](https://doi.org/10.1002/14651858.CD009115.pub3)
- Galuschka m.fl. 2014, *PLOS ONE* — [doi:10.1371/journal.pone.0089900](https://doi.org/10.1371/journal.pone.0089900)
- Gellert m.fl. 2024, *NyS – Nydanske Sprogstudier* — [doi:10.7146/nys.v1i66.148749](https://doi.org/10.7146/nys.v1i66.148749)
- Seymour m.fl. 2003, *British Journal of Psychology* — [doi:10.1348/000712603321661859](https://doi.org/10.1348/000712603321661859)
- Sénéchal & Young 2008, *Review of Educational Research* — [doi:10.3102/0034654308320319](https://doi.org/10.3102/0034654308320319)
- Andersen & Nielsen 2016, *PNAS* — [doi:10.1073/pnas.1607946113](https://doi.org/10.1073/pnas.1607946113)
- McTigue m.fl. 2020, *Reading Research Quarterly* — [doi:10.1002/rrq.256](https://doi.org/10.1002/rrq.256)
- Zorzi m.fl. 2012, *PNAS* — [doi:10.1073/pnas.1205566109](https://doi.org/10.1073/pnas.1205566109)
- Hakvoort m.fl. 2017, *Journal of Experimental Child Psychology* — [doi:10.1016/j.jecp.2017.07.010](https://doi.org/10.1016/j.jecp.2017.07.010)
- Łuniewska m.fl. 2022, *Learning and Instruction* — [doi:10.1016/j.learninstruc.2021.101576](https://doi.org/10.1016/j.learninstruc.2021.101576)
- Galliussi m.fl. 2020, *Annals of Dyslexia* — [doi:10.1007/s11881-020-00194-x](https://doi.org/10.1007/s11881-020-00194-x)
- Schneps m.fl. 2013, *PLOS ONE* — [doi:10.1371/journal.pone.0071161](https://doi.org/10.1371/journal.pone.0071161), [doi:10.1371/journal.pone.0075634](https://doi.org/10.1371/journal.pone.0075634)
- Niklaus m.fl. 2023, *CHI* — [doi:10.1145/3544548.3581367](https://doi.org/10.1145/3544548.3581367)
- Azzarello m.fl. 2026, *Annals of Dyslexia* — [doi:10.1007/s11881-026-00389-8](https://doi.org/10.1007/s11881-026-00389-8)
- Wery & Diliberto 2017, *Annals of Dyslexia* — [doi:10.1007/s11881-016-0127-1](https://doi.org/10.1007/s11881-016-0127-1)
- Häikiö m.fl. 2015, *Journal of Cognitive Psychology* — [doi:10.1080/20445911.2014.982126](https://doi.org/10.1080/20445911.2014.982126)
- Lopes & Barrera 2019, *Estudos de Psicologia (Natal)* — [doi:10.22491/1678-4669.20190035](https://doi.org/10.22491/1678-4669.20190035)
- Dreschinski 2022, ph.d.-afhandling, PH Heidelberg — [doi:10.46586/SLLD.254](https://doi.org/10.46586/SLLD.254)
- Brügelmann 2025, rapport på peDOCS, ikke fagfællebedømt — [doi:10.25656/01:34472](https://doi.org/10.25656/01:34472)
- Goodwin & Ahn 2010, *Annals of Dyslexia* — [doi:10.1007/s11881-010-0041-x](https://doi.org/10.1007/s11881-010-0041-x)
- Arnbak & Elbro 2000, *Scandinavian Journal of Educational Research* — [doi:10.1080/00313830050154485](https://doi.org/10.1080/00313830050154485)
- Gellert m.fl. 2021, *Reading Research Quarterly* — [doi:10.1002/rrq.325](https://doi.org/10.1002/rrq.325)
- Wood m.fl. 2018, *Journal of Learning Disabilities* — [doi:10.1177/0022219416688170](https://doi.org/10.1177/0022219416688170)
- Keelor m.fl. 2023, *Annals of Dyslexia* — [doi:10.1007/s11881-023-00281-9](https://doi.org/10.1007/s11881-023-00281-9)
- Gerbier m.fl. 2018, *Computer Speech & Language* — [doi:10.1016/j.csl.2017.07.003](https://doi.org/10.1016/j.csl.2017.07.003)
- Lee & Yoon 2017, *Journal of Learning Disabilities* — [doi:10.1177/0022219415605194](https://doi.org/10.1177/0022219415605194)
- Lauer-Schmaltz m.fl. 2014, *Didaktik Deutsch* — [doi:10.25656/01:17152](https://doi.org/10.25656/01:17152)
- Zimmermann m.fl. 2021, *Remedial and Special Education* — [doi:10.1177/0741932519855058](https://doi.org/10.1177/0741932519855058)
- Olson & Wise 1992, *Reading and Writing* — [doi:10.1007/BF01027488](https://doi.org/10.1007/BF01027488)
- Elbro m.fl. 1996, *Scandinavian Journal of Psychology* — [doi:10.1111/j.1467-9450.1996.tb00647.x](https://doi.org/10.1111/j.1467-9450.1996.tb00647.x)
- Trecca m.fl. 2021, *Language Learning* — [doi:10.1111/lang.12450](https://doi.org/10.1111/lang.12450)
- Griffiths m.fl. 2016, *Ophthalmic & Physiological Optics* — [doi:10.1111/opo.12316](https://doi.org/10.1111/opo.12316)
- Suttle m.fl. 2018, *Clinical and Experimental Optometry* — [doi:10.1111/cxo.12676](https://doi.org/10.1111/cxo.12676)
- Takacs, Swart & Bus 2015, *Review of Educational Research* — [doi:10.3102/0034654314566989](https://doi.org/10.3102/0034654314566989)
- Bus m.fl. 2026, *Early Education and Development* — [doi:10.1080/10409289.2025.2571978](https://doi.org/10.1080/10409289.2025.2571978)
- Mol m.fl. 2008, *Early Education and Development* — [doi:10.1080/10409280701838603](https://doi.org/10.1080/10409280701838603)
- Noble m.fl. 2019, *Educational Research Review* — [doi:10.1016/j.edurev.2019.100290](https://doi.org/10.1016/j.edurev.2019.100290)

## Kendte begrænsninger

- Orddele bruger en ordliste og enkle regler: ord, der ikke står på listen, forbliver hele, og flertydige ord (f.eks. „anden“) deles ikke. Kun dansk indtil videre.
- Ord uden for rettelseslisterne bruger stadig mønstre til orddeling ved linjeskift, som kan udelade stavelser på ét bogstav eller vælge uhensigtsmæssige grænser til læsning. Skriftlige grupper er ikke lydskrift, især på dansk, og udtalen kan variere. Tjek teksten, og ret grænserne med `·`. De manuelle rettelser bliver i bogen på enheden og bliver ikke indsamlet eller uploadet.
- Tekst oven på illustrationer eller i dekorative skrifttyper bliver genkendt dårligere.
- Kun de gamle bogstaver bliver fjernet: papiret eller billedet under dem bliver udfyldt ud fra omgivelserne (inpainting), så ujævnt lys og papirets struktur bliver, som de var. Står teksten på en illustration, får den nye tekst en blød, lys glorie. Fine, regelmæssige mønstre kan se lidt slørede ud, hvor teksten stod.
- På bogens side gælder skriftstørrelse og afstande, så langt der er plads: størrelsen først, derefter så meget af afstanden, som kan være der. Er der ikke plads til den valgte størrelse, siger indstillingerne det; til rigtig stor skrift er visningen „Kun teksten“ bedre.
- Sidegenkendelsen er forsigtig: fotografér én side i midten af billedet med mindst tre synlige kanter. Appen foreslår kun en ramme, når sidens kanter er tydelige; er folden svag, eller er kanten af et billede lige så tydelig, skal du selv sætte hjørnerne. Kontrollér altid rammen, før du godkender: den kan skære en smal stribe af siden eller få en stribe af siden ved siden af eller nedenunder med.
- Den automatiske krumning følger sidens synlige kanter. En skjult eller afskåret kant giver ingen oplysninger om krumningen; folder inde på siden og komplicerede buer kan stadig kræve, at kanternes midtpunkter justeres i hånden.
- Den samme bog kan være åben i flere faner, og du kan læse i dem alle. Den første fane, der gemmer en ændring, vinder: hvis du vender tilbage til værkstedet i en anden eller ændrer noget dér, stopper den fane, gemmer ikke noget oven i den nyere udgave, viser det, du har skrevet, så du kan kopiere det, og tilbyder at hente den nyeste udgave. Billeder og andre ændringer, der ikke blev gemt dér, skal laves igen.
- Genindlæs faner, der allerede var åbne, når appen er blevet opdateret. En ældre udgave af appen, der stadig kører i en anden fane, følger ikke denne regel og kan overskrive nyere ændringer.

Rettelserne til læseord skelner mellem stavelser og tilladte orddelinger ved linjeskift: se [Dansk Sprognævns vejledning](https://sproget.dk/typiske-problemer/orddeling/), [de officielle tyske regler, §84](https://www.rechtschreibrat.com/DOX/RfdR_Amtliches-Regelwerk_2024.pdf) og [IES' vejledning om engelske stavelsestyper](https://ies.ed.gov/use-work/resource-library/resource/other-resource/supporting-your-childs-reading-home). Listerne vedligeholdes i projektet; rettelserne indeholder ingen ekstern ordbog.

## Roadmap

Roadmappen er opdelt i epics og stories (se [CONTRIBUTING.md](CONTRIBUTING.md)). [ROADMAP.md](ROADMAP.md) viser alle åbne issues i den planlagte rækkefølge (Now, Next, Later, Ideas, på engelsk); det, der er planlagt, har [mærket `roadmap`](https://github.com/eikrad/laesehjaelper/issues?q=is%3Aissue%20is%3Aopen%20label%3Aroadmap). Idéer og fejl meldes som [issue](https://github.com/eikrad/laesehjaelper/issues/new). Vil du bidrage, så læs [CONTRIBUTING.md](CONTRIBUTING.md).

## Ansvarsfraskrivelse

Læsehjælper er et gratis hobbyprojekt og ikke et færdigt produkt. Tekstgenkendelse og stavelsesdeling laver fejl, så tjek altid teksten, før et barn læser den. Appen erstatter ikke undervisning, læsevejledning eller en udredning for ordblindhed.

Billeder og bøger bliver kun behandlet og gemt på brugerens egen enhed. Bøger er beskyttet af ophavsret: brug kun Læsehjælper til bøger, du selv har adgang til, og kun til privat brug, og del ikke omdannede bøger uden at have rettighederne.

Softwaren stilles til rådighed, som den er, uden nogen form for garanti.

## Licens

Koden er udgivet under [MIT-licensen](LICENSE). Komponenter fra tredjepart har deres egne licenser, se [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

De fulde licens- og ophavsretstekster for skrifter og PDF-komponenter findes i [`licenses/`](licenses/). Appen indeholder siden „Licenser og skrifter“, som også virker offline og er linket fra afsnittet om appen på forsiden.
