# Dictionary coverage

Made by `npm run dict:coverage` (from `app/`), for the 5244 live dictionary entries that have a level.
Dictionary revision `v9 sha256:d451d0aca42075ce`. An "example" is what the word's page shows first: a sentence whose
link to the word is certain, else a computer-matched one (labelled so on the page); "example audio"
means that sentence has a clip. The popover shows certain examples only.

| Has | Words | Missing | Share | Target |
|---|---|---|---|---|
| meaning | 5244 | 0 | 100.0% |  |
| table | 4430 | 814 | 84.5% |  |
| example | 4061 | 1183 | 77.4% |  |
| certain example | 3168 | 2076 | 60.4% |  |
| headword audio | 3872 | 1372 | 73.8% | **below 95%** |
| example audio | 4057 | 1187 | 77.4% | **below 85%** |

## Headword audio by kind

| Heard for the word | Words |
|---|---|
| human recording | 510 |
| generated voice | 3362 |
| recording still to download | 1369 |
| nothing | 3 |

A recording still to download is a Wikimedia Commons file the dictionary links and the manifest lacks:
until it arrives the word has no audio button. "Nothing" includes single consonant letters, which the
speech service cannot say.

## What is missing

### Without table (first 50, most frequent first)

a (article, A1), nem (adv, A1), az (article, A1), hogy (conj, A1), és (conj, A1), én (pron, A1), is (adv, A1), de (conj, A1), meg (conj, A1), csak (adv, A1), ha (conj, A1), ő (pron, A1), vagy (conj, A1), te (pron, A1), el (adv, A1), itt (adv, A1), már (adv, A1), még (adv, A1), ne (adv, A1), ki (adv, A1), úgy (adv, A1), vele (pron, A1), miért (adv, A1), akkor (adv, A1), jól (adv, A1), mint (conj, A1), nincs (verb, A1), nagyon (adv, A1), mert (conj, A1), lehet (verb, A1), minden (det, A1), sem (conj, A1), így (adv, A1), be (adv, A1), volna (particle, A1), oké (intj, A1), ők (pron, A1), le (adv, A1), neki (pron, A1), fel (adv, A1), ott (adv, A1), valami (adv, A1), majd (adv, A1), mindig (adv, A1), talán (adv, A1), amikor (adv, A1), hol (adv, A1), szóval (adv, A1), kis (adj, A1), rá (pron, A1)

### Without example (first 50, most frequent first)

volna (particle, A1), ó (verb, A1), isten (noun, A1), megöl (verb, A1), öl (verb, A1), fene (noun, A1), oh (intj, A1), dr. (noun, A1), ezen (det, A1), ugyan (conj, A1), azon (det, A1), francba (intj, A1), ügynök (noun, A1), akár (conj, A1), üdv (noun, A1), halló (adj, A1), elő (noun, A1), vagyis (conj, A1), h (conj, A1), gyilkosság (noun, A2), gyilkos (adj, A2), mindegy (adj, A2), mármint (conj, A2), rengeteg (noun, A2), atya (noun, A2), rohadt (adj, A2), dehogy (particle, A2), frank (noun, A2), t (character, A2), á (intj, A2), bizony (adv, A2), hála (noun, A2), i/languages A to L (character, A2), l (character, A2), hadnagy (noun, A2), lelő (verb, A2), támadás (noun, A2), ah (intj, A2), harc (noun, A2), o (character, A2), szex (noun, A2), ördög (noun, A2), felség (noun, A2), tábornok (noun, A2), lévő (verb, A2), bébi (noun, A2), őrmester (noun, A2), m (noun, A2), kisasszony (noun, A2), pofa (noun, A2)

### Without certain example (first 50, most frequent first)

a (article, A1), nem (adv, A1), az (article, A1), hogy (conj, A1), ez (pron, A1), egy (article, A1), mi (pron, A1), az (pron, A1), de (conj, A1), meg (conj, A1), lesz (verb, A1), ha (conj, A1), ő (pron, A1), vagy (conj, A1), jó (adj, A1), el (adv, A1), ki (adv, A1), vele (pron, A1), miért (adv, A1), mint (conj, A1), nagyon (adv, A1), mert (conj, A1), lehet (verb, A1), minden (det, A1), így (adv, A1), be (adv, A1), volna (particle, A1), oké (intj, A1), le (adv, A1), neki (pron, A1), fel (adv, A1), valami (adv, A1), mindig (adv, A1), ad (verb, A1), nagy (adj, A1), hol (adv, A1), szóval (adv, A1), rá (pron, A1), hé (noun, A1), más (pron, A1), elég (adj, A1), igaz (adj, A1), ó (verb, A1), isten (noun, A1), ide (adv, A1), vissza (adv, A1), ma (adv, A1), egész (adj, A1), szerinte (pron, A1), több (noun, A1)

### Without headword audio (first 50, most frequent first)

érdekes (adj, A1), hamarosan (adv, A1), fut (verb, A1), többi (noun, A1), többi (adj, A1), alig (adv, A1), elő (noun, A1), második (num, A1), tűz (noun, A1), test (noun, A1), erő (noun, A1), vagyis (conj, A1), gép (noun, A1), sokáig (adv, A1), biztonság (noun, A1), alkalom (noun, A1), édes (adj, A1), benne (pron, A2), fehér (adj, A1), mellett (postp, A2), hatalmas (adj, A2), baba (noun, A1), csodálatos (adj, A2), gyilkosság (noun, A2), ennyire (adv, A2), látszik (verb, A2), előtte (pron, A2), fekete (adj, A1), hang (noun, A2), meleg (noun, A1), darab (noun, A2), ország (noun, A2), veszélyes (adj, A2), figyelem (noun, A2), régen (adv, A2), gondolkodik (verb, A2), keresztül (postp, A2), magas (adj, A2), lehetséges (adj, A2), felé (postp, A2), belül (postp, A2), gyilkos (adj, A2), alá (postp, A2), üt (verb, A2), előre (adv, A2), éjszaka (noun, A1), mindegy (adj, A2), utca (noun, A1), értelem (noun, A2), mely (pron, A2)

### Without example audio (first 50, most frequent first)

volna (particle, A1), ó (verb, A1), isten (noun, A1), megöl (verb, A1), öl (verb, A1), fene (noun, A1), oh (intj, A1), dr. (noun, A1), ezen (det, A1), ugyan (conj, A1), azon (det, A1), francba (intj, A1), ügynök (noun, A1), akár (conj, A1), üdv (noun, A1), halló (adj, A1), elő (noun, A1), vagyis (conj, A1), h (conj, A1), gyilkosság (noun, A2), gyilkos (adj, A2), mindegy (adj, A2), mármint (conj, A2), rengeteg (noun, A2), atya (noun, A2), rohadt (adj, A2), dehogy (particle, A2), frank (noun, A2), t (character, A2), á (intj, A2), bizony (adv, A2), hála (noun, A2), i/languages A to L (character, A2), l (character, A2), hadnagy (noun, A2), lelő (verb, A2), támadás (noun, A2), ah (intj, A2), harc (noun, A2), o (character, A2), szex (noun, A2), ördög (noun, A2), felség (noun, A2), tábornok (noun, A2), lévő (verb, A2), bébi (noun, A2), őrmester (noun, A2), m (noun, A2), kisasszony (noun, A2), pofa (noun, A2)
