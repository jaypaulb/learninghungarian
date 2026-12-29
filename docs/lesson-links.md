# What each lesson links to under "Keep going"

Every published lesson ends with cards that send the learner on to a story, a grammar page, a drill or a practice conversation. This page records which ones, why, and who checked it. The links themselves are the `links` section of each lesson file ([how to write it](content-authoring.md#links-what-comes-after-the-lesson)); when you change one, change its row here.

Last checked against the stories, pages, drills and scenarios of main at `2a5b6ae4` (2026-12-29).

## How a link was chosen

- The story has the lesson's level and is reviewed. C1 has no stories yet, so its lessons link B2 ones. It uses the lesson's grammar or is about its subject, and the quoted words are in it.
- The grammar page and the drill cover what the lesson teaches. They may be labelled with another level when no closer one exists.
- A scenario is linked only when the learner can use the lesson in it. Many lessons have none.
- The [sound pair drills](content-authoring.md#sound-pairs-which-of-two-words) are not linked: they stay closed until native speakers have confirmed their clips, and the import refuses them. The `a1-smoke-test` draft has no links.

## When a change shows

- A changed link shows after the next import. A lesson a learner saved for reading offline keeps its old cards until they save it again or a new build of the app reaches them.
- A link is an id. When a story, page, drill or scenario gets a new id, change the lessons that link it and import them too.

## Count

| Level | Lessons | Stories | Grammar pages | Drills | Scenarios | Lessons without a story |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | 12 | 32 | 15 | 15 | 4 | 0 |
| A2 | 14 | 41 | 27 | 23 | 11 | 0 |
| B1 | 17 | 49 | 26 | 25 | 7 | 0 |
| B2 | 15 | 31 | 29 | 28 | 5 | 2 |
| C1 | 4 | 2 | 5 | 4 | 0 | 2 |
| All | 62 | 155 | 102 | 95 | 27 | 4 |

## Review

Codex (a second model, read-only) opened the linked items beside the lessons, in six rounds:

1. All 58 lessons, 385 linked items. It called a number of them weak; most were replaced by its own suggestion or by a closer item, or removed.
2. Everything replaced after round 1 and the nine new speaking phrases: 29 fit, 6 weak, none wrong. The nine phrases are correct, natural and taken from their lesson.
3. Nine B1 stories that reached main later: seven fit and are linked. Two were weak and are not linked: `story-a-jegen` for hobbies and `story-a-mehecske` for traditions.
4. Five of the real-life dialogues that came after them: `story-allasinterju` and `story-tul-magas-szamla` fit better than the stories they replaced. The other three were weaker than what was linked.
5. Four of the A2 stories that came last: `story-az-auto-a-ho-alatt` replaced a story with one line of rain in the weather lesson. The other three were weak and are not linked.
6. The four C1 lessons, ten linked items: all fit. It added `story-melyiket-a-kilenc-kozul` for nouns made from verbs.

No native speaker has checked the mapping.

### Kept although the review called them weak

Nothing closer exists yet, and a lesson needs at least one page and one drill:

- `a1-greetings`: the `polite-forms` page and drill are A2.
- `a1-pronouns-questions`: both drills go beyond the subject pronouns and question words of the lesson.
- `a1-family`: the `to-have` page and drill are about having, not about family words.
- `a2-health-body`: the possessive drill has few body parts.
- `a2-modal-verbs`: the weekend plans scenario suits declining an invitation, but its suggested phrases use none of the three verbs.
- `a2-weather-seasons`: the drill practises the seasons in two of its nine frames, and no weather.
- `b2-academic-professional`: the page and drill on nouns made from verbs cover one side of formal writing.
- `b2-idioms`: `everyday-patterns` has everyday phrases, not proverbs. No B2 story uses idioms or proverbs, so this lesson and `b2-proverbs` have no story.
- `b2-literature-poetry`: the story is about János vitéz (John the Valiant) but is not in verse.
- `b2-poets-and-books`: no drill practises `-ról/-ről` in the sense "about"; the linked one practises it as a place ending.

## A1

| Lesson | Stories, and what in them fits | Grammar | Drills | Scenario |
| --- | --- | --- | --- | --- |
| `a1-alphabet` | `story-ket-kenyer`: “– Két, hét, két, hét! Nehéz!” (two words one sound apart)<br>`story-az-elso-ho`: “Csak a hó esik.” (eszik and esik: one sound changes the word) | `alphabet-and-sounds` | `drill-alphabet-and-sounds` | none |
| `a1-vowel-harmony` | `story-a-szemuveg`: “Sajt a táskában, tojás az ágyban” (-ban and -ben on words with back and front vowels)<br>`story-az-alma`: “Péter a kertben van.” (házban, konyhában, kertben)<br>`story-feher-kave`: “Levesben jó, kávéban nem!” (levesben and kávéban in one line) | `vowel-harmony` | `drill-vowel-harmony` | none |
| `a1-verb-to-be` | `story-nem-vagyok-anna`: “Mi is ikrek vagyunk!” (vagyok, vagy, vagyunk, and no verb in "Ő a húgom")<br>`story-az-uj-osztaly`: “– Te is új vagy?” (vagyok, vagy, and van for a place) | `to-be` | `drill-to-be` | none |
| `a1-numbers` | `story-tiz-szek`: “– Hat meg öt: tizenegy.” (counting and adding)<br>`story-kilenc-tyuk`: “– Hat, hét, nyolc, kilenc.” (counting to ten)<br>`story-ket-kenyer`: “Kettő! Így jó!” (két and kettő, and why kettő exists) | `numbers-and-counting` | `drill-numbers-by-ear` | none |
| `a1-greetings` | `story-szia-hello`: “„Szia” vagy „helló”” (one word for hello and goodbye)<br>`story-tessek`: “– Köszönöm!” (tessék in every use, with köszönöm)<br>`story-uj-szomszed`: “Szia! Igen, Péter vagyok.” (two people greet each other) | `polite-forms` | `drill-polite-forms` | `a1-coffee` |
| `a1-pronouns-questions` | `story-a-regi-kep`: “– És ki ez a kisbaba?” (ki and hol, with én and ő)<br>`story-van-meg-hely`: “– Ki az?” (the same question to each visitor)<br>`story-a-szemuveg`: “– Miért van sajt a táskában?” (hol, miért and mi questions) | `personal-pronouns`, `question-words` | `drill-personal-pronouns`, `drill-question-words` | none |
| `a1-nouns-articles` | `story-a-konyvtarban`: “Itt csak könyvek vannak.” (a, az, egy and the plural könyvek)<br>`story-az-alma`: “Az asztalon van egy alma.” (egy the first time, then a or az) | `articles`, `plural-nouns` | `drill-articles`, `drill-plural-nouns` | none |
| `a1-accusative` | `story-halat-kerek`: “Halat kérek!” (halat, csirkét, palacsintát)<br>`story-a-konyvtarban`: “Egy kávét és egy szendvicset kérek!” (kérek with -t)<br>`story-a-leves`: “– Vizet! Vizet kérek!” (levest, vizet, pizzát) | `accusative` | `drill-accusative` | `a1-coffee` |
| `a1-adjectives` | `story-kek-vagy-zold`: “Itt van egy szép piros lámpa.” (colours before the noun and after it)<br>`story-a-nagy-repa`: “– Kicsi vagyok, de erős!” (adjectives before the noun and after it)<br>`story-negy-macska`: “De szépek!” (the plural ending on an adjective after the noun) | `adjectives` | `drill-adjectives` | none |
| `a1-present-tense` | `story-beszelsz-magyarul`: “– De most magyarul beszélsz!” (beszél, beszélsz, lakunk)<br>`story-holnap-futok`: “– Péter, ma is futsz?” (futok, futsz, fut)<br>`story-a-nagy-repa`: “Már ők is húznak.” (húz, húznak, segítek, segítesz) | `present-indefinite` | `drill-present-indefinite` | `a1-introductions` |
| `a1-family` | `story-a-regi-kep`: “– Ő a bátyám.” (anyám, apám, bátyám, nagymama)<br>`story-az-uj-szomszedok`: “És ő a feleségem, Zsófi.” (a family introduces itself)<br>`story-nem-vagyok-anna`: “Ő a húgom, Flóra.” (húgom, bátyám) | `to-have` | `drill-to-have` | none |
| `a1-review` | `story-uj-szomszed`: “Egyedül laksz itt?” (introducing yourself and offering a coffee)<br>`story-nem-vagyok-anna`: “Tanár vagyok. És te?” (name and job) | `to-be`, `present-indefinite` | `drill-to-be`, `drill-present-indefinite` | `a1-introductions` |

## A2

| Lesson | Stories, and what in them fits | Grammar | Drills | Scenario |
| --- | --- | --- | --- | --- |
| `a2-definite-conjugation` | `story-zene-ejjel`: “– Hallod ezt?” (hallod, hallom, and hallok with semmit)<br>`story-a-lift`: “– Hallja?” (hallja, hallom)<br>`story-a-fodrasz`: “– Ismeri a fodrászt?” (szereti and ismeri with the object) | `definite-or-indefinite`, `present-definite`, `which-conjugation` | `drill-definite-or-indefinite`, `drill-present-definite` | none |
| `a2-negation` | `story-uj-cim`: “Nagyon jók. Nincsenek!” (nem with a verb, then nincsenek)<br>`story-kati-neni-telefonja`: “Szerdán azonban egy üzenet sem jött.” (nem and sem)<br>`story-zene-ejjel`: “– Én sem – mondta Ádám.” (én nem, én sem, senki sem) | `negation`, `also` | `drill-negation`, `drill-also` | none |
| `a2-location-cases` | `story-kati-neni-telefonja`: “A macska az ablakban, a macska az ágyban, a macska a cipőben” (-ban and -ben, with kanapén)<br>`story-a-sajt`: “Reggel a szék az ablaknál állt.” (sarokban, hűtőn, ablaknál)<br>`story-ket-fekete-taska`: “az irodában sok ember ült az asztalnál” (irodában, asztalnál, terven) | `in-or-on`, `to-at-and-from` | `drill-inessive-superessive`, `drill-inessive` | `a1-asking-the-way` |
| `a2-time` | `story-nagymama-motorja`: “Hétfőn vett egy motort.” (hétfőn, szombat este, tízkor)<br>`story-kati-neni-telefonja`: “Csütörtökön sem.” (szerdán, reggel ötkor, fél hétkor)<br>`story-idopontot-kerek`: “Holnap délelőtt tízkor jó?” (holnap, délelőtt, délután, négykor) | `telling-the-time`, `days-months-and-holidays` | `drill-days-months-and-holidays` | `a2-weekend-plans` |
| `a2-food-restaurant` | `story-az-etlap`: “– Jó estét! Mit kér? – kérdezte a pincér.” (ordering from a menu)<br>`story-gulyas-az-udvaron`: “– Ma gulyást főzünk!” (food words) | `polite-forms`, `which-conjugation` | `drill-polite-forms`, `drill-definite-or-indefinite` | `a1-restaurant`, `a2-table-booking` |
| `a2-shopping-money` | `story-a-csap`: “Mennyibe kerül?” (asking the price)<br>`story-ez-nem-taxi`: “– Mennyibe kerül? – kérdezte Dani, és elővette a pénzt.” (asking the price and taking out the money)<br>`story-a-fodrasz`: “Egy meleg kalapot kérek” (paying, then asking for something in a shop) | `numbers-and-counting`, `this-and-that` | `drill-counting`, `drill-this-and-that` | `a1-market` |
| `a2-modal-verbs` | `story-faj-a-torkom`: “De holnap énekelni akarok!” (akarok and kell with the infinitive)<br>`story-nagymama-motorja`: “de tízkor haza kell jönni!” (kell with the infinitive)<br>`story-kati-neni-telefonja`: “Akkor miért nem tud főzni?” (tud and lehet with the infinitive) | `can-want-must`, `infinitives` | `drill-can-want-must`, `drill-infinitives` | `a2-weekend-plans` |
| `a2-past-indefinite` | `story-magyarul-almodtam`: “Ettek, énekeltek és nagyon gyorsan beszéltek.” (voltam, álmodtam, beszéltek)<br>`story-beteg-vagyok`: “Mindenki táncolt.” (táncolt, énekelt, ült)<br>`story-hol-a-torta`: “Szabó úr kétszer evett.” (ment, várt, dolgozott, evett) | `past-tense` | `drill-past-indefinite` | none |
| `a2-past-definite` | `story-a-sajt`: “Te etted meg a sajtot?” (definite past with the cheese)<br>`story-a-betoro`: “Kinyitotta az ajtót, és megállt.” (definite and indefinite past side by side)<br>`story-a-vers`: “Hétfőn felhívta a nagymamát” (felhívta, elmondta, hallotta) | `past-tense-definite`, `past-tense` | `drill-past-definite` | none |
| `a2-possession` | `story-a-vaza`: “Szeptemberben Gábor macskája már a vázában aludt.” (Anna születésnapja, Gábor macskája, vázám)<br>`story-ket-fekete-taska`: “Ez a lányom táskája.” (lányom, táskája, feladatod)<br>`story-uj-cim`: “Igen, itt az aláírása.” (tulajdonosát, aláírása, macskám, címe) | `possessive-endings`, `to-have` | `drill-guide-possessive-endings`, `drill-to-have` | none |
| `a2-transport-travel` | `story-ez-nem-taxi`: “Az állomásra, kérem!” (to the station in a hurry)<br>`story-a-vegallomas`: “Emma a buszon ült.” (a bus ride too far)<br>`story-a-piros-jel`: “– Ez az út a hegyre megy?” (asking where a path goes, with -re) | `into-and-onto` | `drill-illative-sublative` | `a1-train-ticket` |
| `a2-weather-seasons` | `story-a-piros-jel`: “Vasárnap szép idő volt.” (a walk in good weather)<br>`story-a-vaza`: “Télen Gábor ajándékot keresett.” (one story through májusban, nyáron, szeptemberben, télen)<br>`story-az-auto-a-ho-alatt`: “Egész éjjel esett a hó.” (a street after a night of snow) | `to-be`, `word-order` | `drill-days-months-and-holidays`, `drill-to-be` | `a1-weather-neighbour` |
| `a2-health-body` | `story-faj-a-torkom`: “Tegnap este kezdődött.” (a sore throat at the pharmacy)<br>`story-idopontot-kerek`: “Három napja fáj a hátam” (a call to the surgery)<br>`story-ot-palacsinta`: “A fejem is fáj. És a lábam is!” (hasam, fejem, lábam at the doctor's) | `possessive-endings`, `word-order` | `drill-guide-possessive-endings` | `a2-doctor`, `a2-pharmacy` |
| `a2-review` | `story-az-etlap`: “Este bement egy kis étterembe” (an evening out told in the past)<br>`story-beteg-vagyok`: “Fáj a torkom.” (a day told in the past, with health and kell)<br>`story-a-piros-jel`: “Vasárnap szép idő volt.” (a trip told in the past, with the weather) | `past-tense`, `which-conjugation` | `drill-past-indefinite`, `drill-definite-or-indefinite` | `a2-broken-appliance` |

## B1

| Lesson | Stories, and what in them fits | Grammar | Drills | Scenario |
| --- | --- | --- | --- | --- |
| `b1-future-intentions` | `story-huszonhet-ev-mulva`: “– Ők is nekem fognak dolgozni?” (leszek, lesz, fognak and the present for plans)<br>`story-a-harmadik-sor`: “Lili egy verset fog mondani a színpadon.” (fog with the infinitive)<br>`story-a-sotet-utca`: “De válaszolni fognak.” (fog after the infinitive) | `future-with-fog` | `drill-future-with-fog` | `a2-weekend-plans` |
| `b1-conditional` | `story-tul-magas-szamla`: “Meg tudná nézni most a mérőórát?” (megmondaná and meg tudná nézni as polite requests)<br>`story-a-csaladi-kormany`: “– Kellene nekünk egy kormány” (kellene)<br>`story-egy-szek-a-masodikon`: “A liftről szeretnék beszélni.” (szeretnék, szeretne) | `would-present` | `drill-conditional` | `b1-job-interview` |
| `b1-imperative` | `story-a-kiskakas-gyemant-felkrajcarja`: “add vissza a gyémánt félkrajcáromat!” (add vissza to one person, dobjátok and vigyétek to several)<br>`story-te-vagy-maga`: “taníts meg angolul!” (magázd, taníts, tegeződjünk)<br>`story-a-doboz-amely-enekel`: “– Akkor énekelj a levesnek!” (énekelj to a friend, énekeljen to a stranger) | `commands-and-requests`, `command-sound-changes` | `drill-imperative`, `drill-command-sound-changes` | none |
| `b1-dative` | `story-hol-a-csomag`: “ezért odaadtam a csomagot Ádámnak” (a parcel handed from one person to the next)<br>`story-a-ket-kolto`: “azonnal írt egy ismeretlen embernek” (letters to someone)<br>`story-mindjart-jovok`: “Kati néni mindenkinek ad egy tányér levest” (giving something to someone) | `to-and-for-someone` | `drill-dative` | none |
| `b1-instrumental` | `story-seta-a-balatonban`: “A család vonattal megy a Balatonhoz, Kati nénivel együtt.” (vonattal, Kati nénivel, könyvvel)<br>`story-te-vagy-maga`: “Délután Ádámmal találkozik.” (találkozik with -val, -vel)<br>`story-utlevel-a-fiokban`: “Nem autóval mennek” (unokájával, Katával, autóval) | `with-and-by` | `drill-instrumental` | none |
| `b1-other-cases` | `story-hol-a-csomag`: “Ekkor hazaér Lili az iskolából.” (iskolából, néninél, Zsófinak)<br>`story-mindjart-jovok`: “– Gyertek át hozzám! Nálam működik a fűtés.” (hozzám, nálam, Kati néninél)<br>`story-utlevel-a-fiokban`: “A házát láttam az ablakból” (ablakból, zsebéből, hídon) | `cases-at-a-glance`, `to-at-and-from`, `out-of-and-off`, `for-and-to-fetch`, `until-and-as-far-as` | `drill-mixed-place-cases`, `drill-allative-adessive-ablative`, `drill-elative-delative`, `drill-for-and-to-fetch`, `drill-until-and-as-far-as` | none |
| `b1-possession-with-cases` | `story-utlevel-a-fiokban`: “Az útlevelet a zsebébe teszi” (zsebébe, zsebéből, unokájával)<br>`story-a-masik-kabat`: “Egy férfi most az én kabátomban megy a hídra” (kabátomban, zsebében, zsebébe)<br>`story-nagymama-doboza`: “Luca felírja a három dátumot a füzetébe.” (nagymamájához, füzetébe) | `in-my-bag` | `drill-in-my-bag` | none |
| `b1-comparatives-superlatives` | `story-harom-varosbol-egy`: “– Én vagyok a legszebb, tehát Buda!” (legidősebb, legszebb, legnagyobb)<br>`story-a-so`: “Az egyik ország sokkal szebb volt, mint a másik kettő.” (sokkal szebb, mint and legszebb, legidősebb, legkisebb)<br>`story-nagymama-doboza`: “A te történeted jobb, mint a könyv.” (jobb, mint and sokkal nagyobb) | `comparison`, `much-better-and-faster` | `drill-comparison`, `drill-much-better-and-faster` | none |
| `b1-relative-clauses` | `story-a-csaladi-kormany`: “– Te vagy a miniszter, aki mosogat.” (aki and azt, amit)<br>`story-az-elso-kiraly`: “ahol csak egy nyelv és egy szokás van” (az, aki and ahol)<br>`story-a-harmadik-sor`: “amely nem akar esőt hozni” (amely) | `who-which-where` | `drill-who-which-where` | none |
| `b1-work-professions` | `story-az-elso-nap`: “Ez volt az első napja az új munkahelyén.” (a first day in an office, with igazgató and titkárnő)<br>`story-hova-lett-a-penzem`: “Vera ma kapta meg az első fizetését.” (pay, tax and a colleague)<br>`story-allasinterju`: “Előtte egy szállodában dolgoztam recepciósként.” (a job interview, with recepciósként) | `as-a-teacher` | `drill-as-a-teacher` | `b1-job-interview` |
| `b1-more-professions` | `story-a-csaladi-kormany`: “mert orvos. Nagymama pedig az oktatási miniszter, mert tanár volt” (miniszter, orvos, tanár, bíró)<br>`story-hol-van-a-nagy-terem`: “– Én vagyok az új takarító” (takarító and képviselő)<br>`story-az-utolso-oldal`: “De mindig a kertész a gyilkos!” (kertész, könyvtáros and orvos) | `as-a-teacher` | `drill-as-a-teacher` | `b1-job-interview` |
| `b1-housing-home` | `story-mindjart-jovok`: “nem működik a fűtés” (a cold flat, with mellett and mögött)<br>`story-hol-a-csomag`: “az ágyam alatt van” (floors and doors of a block, with alatt and előtt)<br>`story-a-szekreny-a-lepcson`: “A harmadik és a második emelet között a lépcső balra fordul.” (moving a wardrobe between floors, with között, fölött and mellette) | `postpositions` | `drill-postpositions` | `a2-flat-viewing` |
| `b1-hobbies-leisure` | `story-seta-a-balatonban`: “– Fiatalon nagyon jól úsztam” (swimming and chess)<br>`story-ket-vers-ket-dal`: “Dóra meghívta Markot a stadionba” (an invitation to a match) | `infinitives`, `command-sound-changes` | `drill-infinitives` | `a2-weekend-plans` |
| `b1-hungarian-traditions` | `story-harom-piros-nap`: “Augusztus 20-án nagyon meleg van.” (the public holidays of a year)<br>`story-a-hal-a-kadban`: “Ez lesz a karácsonyi vacsora” (the Christmas fish and pasta with poppy seeds)<br>`story-az-elso-kiraly`: “minden évben augusztus 20-án ünnepeljük” (who 20 August is about) | `days-months-and-holidays` | `drill-days-months-and-holidays` | none |
| `b1-national-days-guests` | `story-harom-piros-nap`: “A kabátomon pedig nem virág van, hanem kokárda.” (15 March and 23 October, and a neighbour asks a guest in)<br>`story-egy-esos-nap-marciusban`: “Március 15. ma nemzeti ünnep.” (what happened on 15 March 1848)<br>`story-harom-varosbol-egy`: “készen volt a Lánchíd” (Széchenyi and the Lánchíd) | `days-months-and-holidays` | `drill-days-months-and-holidays` | none |
| `b1-news-current-events` | `story-a-csaladi-kormany`: “– De én nem értek egyet!” (nem értek egyet, igaza van)<br>`story-a-sotet-utca`: “Az utcánkban három hete nem ég a lámpa.” (a local problem and a letter to the mayor)<br>`story-jogom-van-hozza`: “az a véleményem, hogy ez a leves rossz” (saying your opinion) | `that-clauses` | `drill-that-clauses` | `b1-film-opinion` |
| `b1-review` | `story-seta-a-balatonban`: “A család vonattal megy a Balatonhoz, Kati nénivel együtt.” (a trip, who with and how)<br>`story-utlevel-a-fiokban`: “– Amikor gyerek voltam, itt nem volt híd” (a visit, with past and place endings) | `comparison`, `who-which-where`, `would-present` | `drill-comparison`, `drill-who-which-where`, `drill-conditional` | none |

## B2

| Lesson | Stories, and what in them fits | Grammar | Drills | Scenario |
| --- | --- | --- | --- | --- |
| `b2-verbal-prefixes` | `story-talalkozas-egy-fiatalemberrel`: “A könyvet nem vette el tőlem.” (prefix behind the verb after nem)<br>`story-az-ajanlat`: “Lilinek egyelőre ne szóljunk” (el kell döntenünk, el akarjátok adni)<br>`story-a-borond`: “– Nyissátok ki” (kinyissa, felemelni, elbúcsúztam) | `prefix-position`, `prefixes-and-aspect`, `verbal-prefixes`, `where-does-the-prefix-go` | `drill-prefix-position`, `drill-prefixes-and-aspect`, `drill-prefix-meaning`, `drill-where-does-the-prefix-go` | none |
| `b2-subjunctive` | `story-a-tolmacs`: “– Mondd meg neki, hogy egyen még” (hogy egyen, hogy vigyázzak)<br>`story-harom-boritek`: “hogy ő nyissa ki a borítékokat” (hogy nyissa ki)<br>`story-a-borond`: “azt írta, hogy menjek utána” (hogy menjek) | `subjunctive-after-hogy` | `drill-subjunctive-after-hogy` | none |
| `b2-passive-impersonal` | `story-negy-nap-munka`: “de az iroda ajtaja zárva” (zárva, and "they" forms such as folytassák)<br>`story-telefon-az-asztalon`: “ez olvasható rajta” (olvasható on a sign)<br>`story-aramszunet`: “Egy ideig csak a kanalak hangját lehetett hallani.” (lehet with the infinitive, kinyíltak) | `passive-meanings`, `impersonal-forms`, `adverbial-participle` | `drill-passive-meanings`, `drill-impersonal-forms`, `drill-adverbial-participle` | none |
| `b2-complex-sentences` | `story-berelni-vagy-venni`: “Ugyanakkor a bérlőket is óvja az illúzióktól.” (viszont, ugyanakkor, mielőtt, ha)<br>`story-egyedul-vagy-csoporttal`: “„Ha egyedül vagyok, senkitől sem kell megkérdeznem, hogy éhes-e”” (ha, hogy, viszont, ezért)<br>`story-az-eskuvo`: “Mivel mindenki várt, vett egy nagy levegőt” (mivel, amíg, hogy) | `conjunctions`, `although-and-even-if`, `before-after-while`, `conditional-sentences`, `why-and-what-for` | `drill-conjunctions`, `drill-although-and-even-if`, `drill-before-after-while`, `drill-conditional-sentences`, `drill-why-and-what-for` | none |
| `b2-idioms` | none | `everyday-patterns` | `drill-everyday-patterns` | none |
| `b2-proverbs` | none | `pointing-words-and-clauses` | `drill-pointing-words-and-clauses` | none |
| `b2-sayings` | `story-het-krajcar`: “alig hitt a szemének” (a saying whose ending changes with the person)<br>`story-uj-nevek-az-ajton`: “David nem hitt a fülének” (the same saying with another part of the body) | `everyday-patterns` | `drill-everyday-patterns` | none |
| `b2-formal-informal` | `story-az-allasinterju`: “Meséljen egy kicsit a hátteréről!” (a formal interview, then te at home)<br>`story-uj-nevek-az-ajton`: “– Önök az új szomszédok?” (Ön to strangers, te to neighbours)<br>`story-mellette-es-ellene`: “Üdvözlettel: a pék.” (te at home, Ön from the neighbours, and a formal sign-off) | `on-maga-tetszik` | `drill-on-maga-tetszik` | none |
| `b2-academic-professional` | `story-negy-nap-munka`: “Először tehát nem egy munkanapot töröltek, hanem az értekezletek felét.” (meetings and how an office works)<br>`story-az-allasinterju`: “– Miért éppen önt válasszuk?” (speaking in front of a panel) | `nouns-from-verbs`, `prefix-position` | `drill-nouns-from-verbs`, `drill-prefix-position` | `b2-cars-in-the-centre` |
| `b2-literature-poetry` | `story-janos-vitez`: “A vízbe dobta a virágot” (Petőfi's long poem retold in prose) | `topic-and-comment` | `drill-topic-and-comment` | none |
| `b2-poets-and-books` | `story-het-krajcar`: “Szegények voltunk, de anyámnál vidámabb embert sohasem ismertem.” (a short story by Móricz, retold)<br>`story-janos-vitez`: “mostantól János vitéz a neve” (Petőfi's best-known tale, retold)<br>`story-a-tolvaj-fordito`: “A kiadó éppen fordítót keresett egy angol regényhez.” (a story about a novel, by Kosztolányi, retold) | `out-of-and-off` | `drill-elative-delative` | none |
| `b2-humor-wordplay` | `story-az-allasinterju`: “– Apa, a háttered nem a hátad!” (a joke built on hát and háttér)<br>`story-talalkozas-egy-fiatalemberrel`: “Nem rossz.” (faint praise) | `endings-that-look-alike` | `drill-endings-that-look-alike` | none |
| `b2-debate-argumentation` | `story-a-vita`: “Lili papírján is csak egyetlen szó volt: ellene.” (arguing the other side)<br>`story-kell-e-a-hazi-feladat`: “Tudja, hogy a barátjának ebben igaza van.” (two teachers, two opinions, a point conceded)<br>`story-auto-nelkul-a-belvarosban`: “„Ez szép volt, nem tagadom.”” (both sides give way a little) | `although-and-even-if`, `prefix-position` | `drill-although-and-even-if` | `b2-city-or-country`, `b2-phones-at-school` |
| `b2-advanced-review` | `story-az-ajanlat`: “Május végéig el kell döntenünk” (prefixes that move, a formal letter, hogy with the subjunctive)<br>`story-a-tolmacs`: “– Mondd meg neki, hogy egyen még” (hogy with the subjunctive, egyen, vigyázzak) | `prefix-position`, `subjunctive-after-hogy`, `passive-meanings` | `drill-prefix-position`, `drill-subjunctive-after-hogy`, `drill-passive-meanings` | `b1-housing-problem` |
| `b2-capstone` | `story-berelni-vagy-venni`: “A harminchárom éves grafikus tíz éve albérletben él” (renting against buying) | `may-and-can`, `would-present` | `drill-may-and-can`, `drill-conditional` | `a2-flat-viewing` |

## C1

| Lesson | Stories, and what in them fits | Grammar | Drills | Scenario |
| --- | --- | --- | --- | --- |
| `c1-long-noun-phrases` | none | `participles` | `drill-participles` | none |
| `c1-sentence-into-noun` | `story-melyiket-a-kilenc-kozul`: “a legkisebb születésekor” (a clause made into a noun with a possessive ending) | `nouns-from-verbs` | `drill-nouns-from-verbs` | none |
| `c1-verb-noun-pairs` | `story-berelni-vagy-venni`: “ennek véget vetünk” (one of the pairs, with the case it needs) | `prefix-position`, `everyday-patterns` | `drill-prefix-position` | none |
| `c1-linking-like-a-writer` | none | `although-and-even-if` | `drill-although-and-even-if` | none |
