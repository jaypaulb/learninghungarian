# The dictionary

Hungarian words from English Wiktionary, as extracted by [wiktextract](https://github.com/tatuylonen/wiktextract)
and published at [kaikki.org](https://kaikki.org/dictionary/Hungarian/). Text licensed CC BY-SA and GFDL;
everything derived from it here (the tables, the sample file) is shared under the same licence.
Credit: [/credits](https://magyarul.nyolc.cc/credits).

Tables: `dict_entries` (one row per word and part of speech), `dict_forms` (every inflected form,
tags from [tags.md](tags.md)), `dict_meta` (what was imported). Not loaded at container start.

## Commands (from `app/`)

```bash
npm run dict:import -- --file <path.jsonl[.gz]>   # or --url <address>; --force re-imports
node scripts/dict/make-sample.mjs <extract.jsonl.gz> <hu_50k.txt>   # rebuild the committed sample
```

`scripts/dev-setup.sh` imports `scripts/dict/sample-hu.jsonl` (2,000 words: every course `vocab:` word,
filled up with frequent ones chosen with [FrequencyWords](https://github.com/hermitdave/FrequencyWords),
CC BY-SA 4.0). `scripts/dev-setup.sh --with-dictionary` imports the Hungarian lines of the extract below
(fetched from the private assets repository, cached in `~/.cache/magyarul/`). `--raw-dictionary`
downloads and imports the raw 3 GB file instead, for moving to a newer source.

## The imported data

The pinned file gives `v10 sha256:d451d0aca42075ce` with importer revision 10.
See the [revision 10 comparison and content inventory](importer-revision-10-differences.md).
The [coverage report](coverage.md) and the published sentence corpus belong to it.

| | |
|---|---|
| Release asset (private `learninghungarian-assets`) | `data-wiktionary-hu-2026-10-30` |
| Contents | the lines of the raw extract with `lang_code` `hu`, unchanged |
| Extracted | 2026-10-30, from the enwiktionary dump of 2026-10-01 |
| Entries in the file | 78,895 |
| Rows after import | 46,914 words, 2,251,981 forms (30,266 pages for a single inflected form left out) |
| Forms flagged `uncertain` | 2,868 |
| Forms with an unmapped tag | 224 |

## What later packages can rely on

- **`dict_entries.id` is stable.** An import updates words by (`lemma`, `pos`) and keeps their id,
  `freq_rank` and `level`. A word that left the source is not deleted: `retired_at` is set (and cleared
  if it returns). Store references to `id`; hide retired words from search and drills, but keep showing
  them where a learner already has them.
- **Words spelled alike with the same part of speech normally share one entry.** A source variant can
  belong to a different headword. The second `vesz` (perish) table belongs to `vész` (perish), which
  the source names as its target. Searching the spelling finds both verbs. The original `vesz`
  (buy, take) keeps its id. There is no general sense-level key.
- **Technical split titles** containing `/languages ` are skipped. The level list is a separate historical
  input. Its unmatched rows give no rank or level to a live entry.
- **A missing prefixed verb** gets a headword when a base lists it under “With verbal prefixes”
  and a verb example independently names it as its middle-voice counterpart. This recovers
  `kinyílik` (open by itself). The source link leads to the base. Neither reference provides a table,
  so the importer adds no inferred forms.
- **Two corrections cover both tables and separate form pages.** `gyerünk` (let’s go) is an interjection.
  The command of `jön` (come) keeps `jöjjünk` (let us come). For `ír` (write), `írt` (wrote, written)
  remains both past and participle. `írott` (written) keeps its adjective entry.
- **The forms of an entry of several words are told apart by `dict_forms.other_word`**: set on the forms
  of a less common word (`szélek`, edges, beside `szelek`, winds). The commonest word lacks such a form, or has it as a
  rare one, in a row of its own: `szók` is a plural of `szó` (the note sol) and a rare one of `szó` (word). The commonest is the
  source's first with a table, but for `COMMONER` in the importer. Meanings and examples are not told apart.
- **A page for one inflected form that shares its entry with a word** (`szám`, my mouth, beside `szám`, number)
  gives only `uncertain` forms: `számat` is no form of the number. The look-up still finds them.
- **`dict_forms.position`** orders the forms with the same tags, 0 for the [usual one](#usual-forms).
- **A page for one inflected form is not an entry.** The source has pages such as "inessive plural of
  `ház`"; the importer (`formPageOf`) leaves them out and adds any spelling the word's own table lacks
  to the word. A page with its own inflection table (comparatives, verbal nouns) is a word and stays.
- **A page whose meaning goes on after naming the form is a word** (`ideig`: "terminative singular of
  idő, for a time"), where the wording names only a number or a case and the page is no pronoun's or
  determiner's: `engem` ("accusative of én: me") is only translated. 13 pages of this source.
- **Two possessives of one word that mean different things** are words too: `borja` (a cow's calf) and
  `borjúja` (a calf a person owns), `fia` and `fiúja`, `neje` and `nője`, `sarkom` and `sarkam`, and the
  forms of `kar` (faculty, arm). The word's entry lists both spellings without telling them apart. 18
  pages, listed in `scripts/dict/tags.mjs` (`SPLIT_POSSESSIVES`).
- **A table that is wrong in the source** is corrected in `scripts/dict/tags.mjs`: `végi` (final) is
  tabulated with back vowels (`véginak` for `véginek`). It is the only adjective or noun in `-i` whose
  stem ends in a front vowel and has the fault; `férfi` (man) takes back vowels rightly.
- **`dict_entries.form_of`** is set on the pages that stay but are no headword (`könyvem`): the words
  they are forms of. Search, drills and word lists can filter on it. Empty (NULL) for a real word.
- **Read through `app/src/lib/server/dict/live.ts`** (`liveEntries`, `liveForms`), which leaves out
  retired words. A query of your own must filter `retired_at IS NULL`; a retired word keeps its forms.
- **`dict_forms` has no stable identity.** Its key is (`form`, `entry_id`, `tags`); do not reference rows.
- **Check `uncertain`** before showing an analysis ([tags.md](tags.md#trust-dict_formsuncertain)).

`freq_rank` and `level` come from the level word lists, below.

## Usual forms

Where a table gives several forms for one cell, `app/content/wordlists/usual-forms.tsv` says which is the usual
one (`lemma`, `pos`, `tags`, `forms` with the usual one first, `rare`, `source`; CC BY-SA 4.0). A cell without a row
keeps the order of the source, which for verbs is a mark of its own: it puts the less usual form in brackets.
The importer (`placeForms` in `scripts/dict/usual.mjs`) stores the order in `dict_forms.position` and gives a form
under `rare` the tag `rare`, so it leaves the word page's tables, the drills' sentences and the grammar tables; a drill still accepts it as an answer. The look-up finds it
and says "rare".

- **`review` rows** are words with a level. Codex judged each cell without seeing the source's order or the
  numbers. Its choice stands unless the form is not the source's first and the other is at least three times as frequent. A form
  is rare only where Codex said so twice, in two separate passes, and the numbers do not show it in use.
- **`frequency` rows** are the other words: a form at least three times as frequent in
  [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (`hu_full.txt`, 2018) as the source's first one,
  not counting forms that are also something else (`legyen`). They only order, and mark nothing as rare.

**Native review.** The content import puts only the 1,148 `frequency` pairs in the usual-forms queue.
Reviewers and admins can choose “Usual forms only” at `/review-queue?kind=usual`. Each item identifies
the word, part of speech, cell and ordered pair. Changing any of these asks for a fresh verdict.
“Right order” confirms the pair unchanged. “Other order” reverses it. “Both equally usual” keeps the
display order and records the tie. Both corrections appear in the admin report. Undo or Ask again
withdraws a verdict. Settled only clears the report.

To prepare a proposed replacement for `app/content/wordlists/usual-forms.tsv`, run this from `app/`
with `DATABASE_URL` pointing to the database containing the reviews. Choose a new output path.

```sh
npm run dict:review-export -- /tmp/proposed-usual-forms.tsv
```

The command refuses to overwrite an existing file. It takes the latest active verdict for each current
pair, marks corrections as `review` and adds a header comment with the cell, review ID and decision.
The ID links to the reviewer in the database without publishing account details. The file has no
tie marker, so the comment preserves the distinction. Compare the proposal with the tracked file.
Commit any corrections with an importer revision bump and renew the grammar and story
checks together. The revision 10 export from a fresh review queue produced no changes. Saving a verdict or exporting a proposal leaves the live dictionary unchanged.

**Limits.** Until a native speaker checks a pair, its order is provisional. The frequency
numbers are from film subtitles, which favour speech over writing, and a cell without numbers of its own follows the sum of
its part of the table. That can put a casual form first, or the form of a homograph that the dictionary does not list. About three in four cells with several forms belong to words too rare for
numbers: they keep the source's order. Of `-ik` verbs the standard form comes first (`dolgozom`), although `dolgozok` is common in speech.

To rebuild the `frequency` rows (for a newer source): download `content/2018/hu/hu_full.txt` of FrequencyWords, then
`node scripts/dict/build-usual.mjs <extract.jsonl.gz> <hu_full.txt>`. After any change of the file raise `IMPORTER`.

## Level word lists

**The levels are this project's own estimate**, not an official or checked grading. No open graded
word list for Hungarian exists.

`app/content/wordlists/levels.tsv` (`lemma`, `pos`, `rank`, `level`, `source`; CC BY-SA 4.0) is
committed, with a row for every ranked word; `level` is empty where a word has a rank only.
`npm run dict:import` copies it onto the live words after every run, so a fresh import keeps ranks
and levels. Retired words get neither. Code that grades text uses `allowedLemmas(level)` in
`app/src/lib/server/dict/levels.ts`, which reads the file, not the database.

A word's level is the lowest of:

1. the level of the first course lesson that teaches it as a `vocab:` item (`course`);
2. A1 if it is in a theme list, `app/content/wordlists/themes/*.txt` (`theme`);
3. its frequency rank: 1 to 600 A1, to 1,500 A2, to 3,000 B1, to 5,000 B2 (`frequency`).

**Rank.** Each form in [FrequencyWords](https://github.com/hermitdave/FrequencyWords) `hu_50k.txt`
(film and TV subtitles) is looked up among the dictionary's words and forms. Where one spelling can
be several words, the language service's lemma and part of speech of the bare form decide. With the
dictionary of 2026-10-30, 94.10% of the file's total count was assigned (5.38% not in the
dictionary, mostly names; 0.51% ambiguous and unresolved), and 11,718 words got a rank.

**Unsuitable words.** `excluded.tsv` (strong swear words, sexual vulgarities, slurs, plain
insults) takes a word's level away and leaves its rank, so the look-up still explains it.
`kept.tsv` lists words the dictionary calls vulgar, offensive or derogatory for a secondary sense
only. `npm run dict:levels` fails and names any levelled word with such a label that is on neither.

**The theme lists** are this project's own selection: written by an AI agent as words a child's story
might use, then checked by a second model. They are not copied from a published list.

**Where it can be wrong.**

- Subtitles are talk from films: police and violence words rank high, and bookish or classroom words
  rank low. An unsuitable word the dictionary does not label is found only by review.
- A bare form has no context, so the service sometimes picks the wrong homograph, and the count
  then goes to the wrong word or part of speech (the solfège note `mi` ranks 311, from forms of
  `mi` (we, what)).
- A course or theme word is matched to the homograph whose meaning shares an English word with the
  lesson's; with no such match, every homograph gets the level.
- **Levels belong to spellings** in `allowedLemmas`: `vár` is allowed at A1 as "to wait", and that
  also lets through `vár` (castle), which is B2. `stories:check` therefore judges a word by its part of speech as well ([story-authoring](../story-authoring.md)).
- Phrases taught as `vocab:` items, and names, get no level from frequency.

**Rebuilding** (after the course, a theme list or the dictionary changes):

```bash
scripts/dev-setup.sh --with-nlp --with-dictionary
source scripts/dev-env.sh && cd app && npm run dict:levels
```

The command reads the sense labels from the file the dictionary was imported from
(`~/.cache/magyarul/raw-wiktextract-data.jsonl.gz`, or `--dictionary <file>`).

The frequency file is downloaded to `~/.cache/magyarul/`. Commit the new `levels.tsv`; on the
production host `npm run dict:import` then applies it.

## Example sentences

From [Tatoeba](https://tatoeba.org)'s weekly exports: text [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/),
a few sentences [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Tables `sentences` and
`sentence_lemmas`. Read them with `examplesFor(entryId, limit)` in `app/src/lib/server/dict/examples.ts`.

**Show the credit with every sentence**: `author`, `sourceUrl`, `licence` and `licenceUrl`, and the
same four `en…` fields for the translation, which has its own author.

**What is kept.** A sentence and a translation, when all of this holds:

- both have a named author who calls themselves a native speaker, or a member marked the sentence OK;
- nobody rated either "not OK", and neither is tagged as rude, sexual, wrong, dated or a word game;
- 3 to 12 words, a whole sentence, no digits or links; the content checks' spelling accepts every word;
- every word resolves to a dictionary word, and every word has a level (by spelling, as `allowedLemmas`);
  a detached verbal prefix (`meg`) counts as part of its verb;
- no word of `content/wordlists/blocklist.txt` or `excluded.tsv` in either language, and no phrase of
  self-harm or wishing to die;
- a second model has judged the pair `ok` (below).

**Screening.** `scripts/dict/screen-sentences.mjs` gives pairs to the Codex CLI, 150 at a time, with the
instruction in `scripts/dict/screen-instruction.txt`: no insults, violence, sexual content, beliefs stated
as fact, named real people or personal data; a faithful translation; correct Hungarian. Every verdict is in
`content/wordlists/sentence-screening.tsv` by Tatoeba id and a digest of both texts, so a rebuild needs no
model and a pair edited upstream has to be judged again. A sentence with any verdict but `ok` is excluded,
and a pair without an `ok` for its texts is neither built nor imported: the import refuses the whole file.

The **level** stored is the level of the sentence's vocabulary: the highest among its words. Grammar is not
graded, so an A1 sentence can use the conditional. A word spelled like an easier one counts as the easier one.

For each of the 5,000 highest-ranked words up to five sentences are chosen, easiest vocabulary and shortest
first, one round per word at a time, 15,000 at most. A word's sentence may be chosen for another word,
so `examplesFor` can have more than five.

**Certain and suggested links.** A link is certain only when the look-up (`resolve()`, below) is certain of
the form: exactly one reliable reading. Otherwise the language service's reading is stored as a suggestion,
which `examplesFor` leaves out unless asked (`{ suggestions: true }`). A form with two readings of one word
(`barátja`) and common homographs (`a`, `egy`, `az`) are therefore only suggestions.

Certainty holds for the dictionary revision the corpus was built with (`dictRevision` on every row). Imported
into any other dictionary, the sample one included, or one with no recorded revision, every link is a
suggestion, and importing another dictionary revision later turns the links already there into suggestions.
After a dictionary update, build and import the corpus again.

**Where it can be wrong.** The screening is a model's judgement. A first, lenient pass left 13 of 300 random
pairs failing a stricter review (4.3%), so the whole corpus was judged again with the present instruction; a
fresh 300 then failed 1 (0.3%). The reviewer was the same model as the screener, so it shares its blind spots.
Names are mostly not in the dictionary, so most sentences with names are out.

**Rebuilding** (after the dictionary, the levels or a list changes; delete
`~/.cache/magyarul/tatoeba/*.bz2 *.csv` first for a newer export):

```bash
scripts/dev-setup.sh --with-nlp --with-dictionary
source scripts/dev-env.sh && cd app
npm run dict:sentences -- --unscreened --out /tmp/round.jsonl.gz   # includes pairs nobody has judged
node scripts/dict/screen-sentences.mjs /tmp/round.jsonl.gz          # judges them
# repeat both until it says "0 pairs to judge": each exclusion lets other sentences in
npm run dict:sentences -- --sample                                  # the corpus, from judged pairs only
```

The corpus is written to `~/.cache/magyarul/tatoeba/` and kept as a release asset of the private
assets repository (`data-tatoeba-hu-en-2026-12-28-r10`); `--sample` rewrites the committed
`scripts/dict/sample-sentences.jsonl`. To load a corpus: `npm run dict:sentences:import -- --file <path>`.
The first analysis takes about eight minutes; it is cached, and a rebuild takes one to two minutes.

## Audio and coverage

Each word that has a level gets a recording of the headword and one of its first example sentence
(the one its page shows first: the first certain sentence, else the first suggested one). Table `dict_audio`, column `sentences.audio_id`; both hold
`<voice>/<id>`, the clip's path under `/audio` without `.mp3`. Read them with `wordMedia` in
`app/src/lib/server/dict/media.ts` and show them with `app/src/lib/word/WordAudio.svelte`, which
carries the credits.

A headword takes a Wikimedia Commons recording when the file is CC0, CC BY or CC BY-SA with a plainly
stated author (voice `commons`; author, licence and source page are stored and shown). Otherwise it is
generated, in one of the two voices by turns (`n` or `m`). Examples use `n`. A text that already has a
clip from the course is not made again.

```bash
source scripts/dev-env.sh && cd app
npm run dict:audio -- --dry-run                                  # what is missing, characters, allowance
ELEVENLABS_API_KEY=... npm run dict:audio -- --bundle dict-4     # a new name each time; --limit <n> clips, --words-only
npm run audio:qa                                                 # ElevenLabs speech-to-text: needs ELEVENLABS_API_KEY, billed
npm run audio:push -- dict-4                                     # then commit audio-manifest.json
npm run dict:coverage                                            # writes docs/word-engine/coverage.md
```

It needs the pinned dictionary and the sentence corpus. It is resumable: a run makes only what the
manifest lacks, and clips are keyed by their text, so a word whose first example changed needs one
new clip. **After every new corpus or dictionary release, run it again** (with a new bundle name).
A run that dies buys again only the clips that were on their way (at most four); what is on disk is
whole. A refusal from Commons holds every request until its `Retry-After`; beyond 15 minutes the run
stops fetching recordings and says when to run again. One audio run at a time per download folder, so a
long recording download blocks other audio runs there.

Recordings are fetched one at a time. A client that gives no contact address is throttled (measured:
under four files a minute, so 1,878 recordings take some eight hours).

### Continuing the first build

The first build stopped with recordings still to download. To continue:

1. Needs: `scripts/dev-setup.sh --with-dictionary` (the pinned dictionary), the sentence corpus imported
   (`dict:sentences:import` with the release file, so that example clips are linked) and ffmpeg.
2. `source scripts/dev-env.sh && cd app && npm run dict:audio -- --dry-run`. The `Missing` line says what is
   left: recordings to download, headwords and sentences to generate. The dry run needs no key.
3. Downloads cost nothing. **The ElevenLabs key is needed whenever the dry run lists anything to generate**
   (more than 0 characters): a run then stops with `ELEVENLABS_API_KEY is not set` unless it has the key or
   is told to leave those alone.
4. `npm run dict:audio -- --bundle dict-2` downloads and generates everything missing. `--no-recordings`
   generates only and downloads nothing; `--words-only` leaves out the sentences; `--limit <n>` makes at most
   n clips. There is no downloads-only flag. `--link-only` makes nothing and needs no key: it fills the
   database from the manifest. Stop a run whenever you like and run it again: it goes on where it stopped.
   After five failures in a row it stops by itself.
5. It is finished when the dry run says `Missing: 0 recordings`.
6. The files are in `app/static/audio/commons/`, listed in `app/audio-manifest.json` under bundle `dict-2`.
   Then `npm run audio:qa` (needs `ELEVENLABS_API_KEY`, billed), `npm run audio:push -- dict-2`,
   `npm run dict:coverage`, and commit the manifest and the report. `audio:verify` wants every clip on
   disk: `npm run audio:pull` first in another checkout.

The letters `l`, `m` and `n` have no audio: the speech service returns an empty file for them.

## Looking a word up

`app/src/lib/server/dict/lookup.ts` has the server's two calls. Use them; do not query the tables
again for this.

- `candidates(form)`: every reading of a spelling, and `accentInsensitive` if it only matched with
  accents and capitals ignored. A capitalised word matches both spellings.
- `resolve(form, context?, offset?)`: the same, with one reading picked. `offset` is where the form
  starts in `context`. Punctuation around the word is ignored, and a bare `meg` also lists the verbal prefix `meg-` (likewise for the other verbal prefixes).

**The certainty rule.** `certain` is true only when the dictionary has exactly one reading of the exact
spelling and that reading is reliable (not `uncertain`, not an accent-insensitive match, not a form's
page). A reading that the language model picked among several is a suggestion: `chosenByModel` is true,
it comes first in `candidates`, every other reading is kept, and `certain` is false. Show it as a
suggestion ("probably"), with the alternatives.

**An older import.** While `dict_meta.revision` is below `FORM_OF_REVISION` (between a deploy and the
re-import), nothing is `certain`: the pages of inflected forms are not marked yet.

**The order of `candidates`.** The model's choice moves to the front; otherwise:

1. forms the dictionary lists, in ordinary use;
2. forms worked out from a possessive (`composed`, below);
3. listed forms with a `usage` (`archaic`, `dated`, `rare`, `dialectal`), then forms' pages and `uncertain` ones.

Within a group they go by frequency rank, then word, part of speech and tags. `halászának` shows why
group 3 is last: the dictionary lists only the archaic verb "they fished", but in modern text it is "to
his or her fisherman". Nothing is left out, and `usage` is there to be shown beside the reading. Retired
words are never returned. `source: 'auto'` is the service's guess for a word that none of the candidates
match; it has no meanings and no `entryId`.

`{ found: false }` means "not in our dictionary", never "not Hungarian". Many correct forms are missing.

**A possessive with a case ending** such as `könyvemet` (my book, as an object) is not in the dictionary,
but `könyvem` (my book) is. The look-up takes a fitting case ending off (`cutCase`) and looks up the rest.
Such a reading has `composed: true` and is never certain. It is also listed beside a dictionary word
spelled the same: `szemét` is "garbage" and "his or her eye" as an object, so it is not certain either
(4,569 of 1.8 million spellings). It never causes a call to the language service by itself.

The vowel of the ending (`-ban` or `-ben`) needs proof: the word's own `-nak`/`-nek` form, or the vowels of
the possessive where they decide (not `i`, `í`, `é`). With no proof, or where the two disagree, there is no
such reading: `aknamezőimban` and `keresztelőjában` are not words. Of the 77,904 such forms that
Wiktionary itself tabulates, 76,752 (98.5%) are found this way. The other 1,152 belong to possessives that no
word's table lists; asking for proof costs none.

**An `-é` form with a case ending** such as `házéban` (in the one belonging to the house) is composed the
same way from `házé`. `-é` never shows the vowel, so only the word's own `-nak`/`-nek` form proves it, and a
plural's linking vowel must agree (`férfiakéban`). Where the dictionary lists a word with a level under the
spelling, no `-é` reading is added: `estét` (good evening) is not made uncertain by "the one belonging to
`est`". Beside a listed word without a level (`szaké`, sake) the `-é` reading comes second and nothing is
certain. `-ul`/`-ül` after `-é` is not composed. The gold group is
`app/src/lib/server/dict/gold-e-forms.tsv`.

**A `-kor` form** ("at": `tízkor`, `karácsonykor`, `halálakor`) is composed too, from a noun, name or
numeral or from a possessive: the source tabulates no temporal forms (its six `-kor` pages are left
out by the importer, so that all are read alike). Where the dictionary lists a word under the spelling,
no `-kor` reading is added: `ilyenkor` (at such times), `gyerekkor` (childhood) and `bokor` (bush) are
not split. A time in digits (`10-kor`, `10:00-kor`) is read as the numeral is (`tízkor`), for whole
hours up to 24. `egykor` is both "formerly" and "at one o'clock", and the dictionary lists both itself. A
compound of `kor` (age) that the dictionary lacks is still read as `-kor` (`sorkor`), never as certain.

The model is often wrong about a bare homograph: it reads `vár` in `A vár szép.` (the castle is
beautiful) as the verb "waits", and the verbal prefix `meg` as "and". That is why it is never certain.

**Inflected-form pages.** The importer leaves out 30,266 of Wiktionary's pages such as `házakban`
("inessive plural of ház"). About 6,800 stay as entries: those with a table of their own (most are
possessives such as `könyvem`) or whose word is missing. The importer marks them in
`dict_entries.form_of` (`pageOf`: the source's `form_of`, else the wording of the meaning; a comparative
with a table stays a word). The look-up drops such a page when the words it points to are candidates.
Otherwise it returns it with `formOf: ['ház']`: never certain, no `entryPath`, and not a headword (show
"a form of ház").

**Service calls.** None without a context, and none for a form with one reading in the dictionary. Otherwise one per
distinct sentence, however many of its words are asked about; so a page of text costs nothing until a
word is tapped, and at most one call per sentence. At most four calls wait at a time: beyond that, or
if the service fails, the answer comes from the dictionary with `certain: false`. Results (5,000) and
analyses (500) are cached in memory: **restart the app after a dictionary import.**

### `GET /api/word`

Public and read-only. `?form=nyúl&context=A kertben ül egy nyúl.&offset=17`; `context` (500
characters at most, one line: control characters are refused) and `offset` are optional. 120 requests a minute per address, then 429. A bad
parameter is 400.

```ts
{ found: false, form }
// or
{ found: true, form, certain, chosenByModel, formOf?, source: 'dictionary' | 'auto', accentInsensitive,
  lemma, pos, tags, labels, parts?, composed?, usage?, otherWord?, uncertain, glosses /* first three */, level, entryId, entryPath,
  candidates: [{ entryId, lemma, pos, tags, labels, parts?, composed?, usage?, otherWord?, uncertain, formOf?, glosses, level, entryPath }] }
```

`entryPath` (`/dictionary/<lemma>`) exists only while the dictionary area is switched on.

## Search and word pages

`search(query, limit, pos)` in `app/src/lib/server/dict/search.ts`, used by `/dictionary` and
`GET /api/dictionary?q=` (public, 240 requests a minute per address), and with `pos=verb` by `/conjugate`, lists in this order:

1. the word itself, then the words the query is a form of: both from `candidates()`, so whatever the
   look-up learns to read is found here too. After them the same with accents ignored
   (`plainReadings`), so `alma` (apple) also finds `álma`, a form of `álom` (dream). In both, doubtful
   and archaic readings come last, whatever their rank;
2. words that start with it, accents ignored (`lemma_plain`);
3. words with it in their English meaning.

Groups 2 and 3 go by frequency rank and leave out the pages of inflected forms (`form_of`) and the
words of `excluded.tsv`, as "Words to start with" does: those are found only by typing them. Half of the
free places are for group 3, or `dog` would list only `dogma` and the like; what one group leaves free
the other fills.

With `pos`, a form's own page is replaced by the live word of that part of speech it leads to, or left out if there is none.

An empty query finds nothing. One of more than 100 characters is 400 from the endpoint and finds nothing
on the page. Every step uses an index.

`/dictionary/<lemma>` has one section for each part of speech (`wordSections` in `page.ts`; the components are
in `app/src/lib/dictionary/`, and the tables of forms are described [below](#the-tables-on-a-words-page)). Only words with a level are
in the sitemap; other pages carry `noindex`. A retired word has no page.

- **Examples** are the certain ones. A word that has none (712 of the 4,972 with a level, `nem` and `jó` among them)
  shows the suggested ones, under a line that says a computer matched them.
- **Taught in** follows a card's `entry_id`; a card without one is matched by its spelling and, among homographs,
  by its meaning (`byMeaning`, as for the levels).
- **Grammar pages** are those with the word in a table that has `forms`; they link back to the words of those tables.

## Explaining the endings

`app/src/lib/engine/morph/`: `labels.ts` says what each tag means, `suffixes.ts` divides the word.
Every reading of the look-up carries both. They cost no call to the language service.

- **`labels`** (`[{ tags, label, explanation }]`), one per ending, in the order of the endings:
  `házakban` gives "plural", "in". Show these always. `sg`, `nominative` and the `present` of a mood
  are left out when there is something else to say. Empty when the reading has no tags.
- **`parts`** (`[{ text, label, tags, stem? }]`), the division `ház|ak|ban`. It is there only when it is
  certain *for that reading*: what is left must be the dictionary form, apart from a final `a`/`e` made
  long (`almá|t`) and the `-ik` of an `-ik` verb (`dolgoz|om`). Never there for an uncertain analysis, an
  inflected-form page, a match that ignores accents, or the language model's own guess (`auto`).
- **A division is only as sure as its reading.** Where the reply is not `certain`, show the first
  reading's division as "probably", with the other candidates and theirs.

The conventions are in the header of `explain.gold.tsv`. The stem is the dictionary's word, which can have
an ending of its own (`nagyobb` (bigger) in `nagyobb|ak`).

### How accurate it is

`explain.test.ts` runs 391 hand-divided forms and fails on any wrong division, or if fewer than 90% of the
forms that can be divided are.

| Group | Divided correctly | Refused correctly | Wrong | Missed |
|---|---|---|---|---|
| All 391 | 284 | 107 | 0 | 0 |
| Nouns, without the next row | 118 | 52 | 0 | 0 |
| Nouns with an owner and a case ending | 52 | 15 | 0 | 0 |
| Verbs | 93 | 32 | 0 | 0 |
| Adjectives, numbers, pronouns, names | 21 | 8 | 0 | 0 |

The gold set was written from grammar before the code, by the same agent. Codex and Gemini each divided
all 391 forms blind; Codex differed on 2 and Gemini on 1 (the file header has them).
**No native speaker has reviewed it.** Because one author wrote both, a second check used 240 random forms of the
full dictionary: Codex divided them blind and agreed with 179 of the 180 the code had divided. The other,
`engedelmévé`, belongs to an inflected-form page, which the look-up never divides.

Known to be refused although they could be divided: `-hat/-het` with the subjunctive (`olvashassak`), the
older `-nők` and `-ék` forms, and `-val/-vá` after a two-letter or double consonant (`heggyel`, `tollal`),
where the spelling hides the stem.

## What a learner knows

`app/src/lib/server/words/state.ts`. `user_lemma_state` counts, per learner, word and sense, how often
the word was met (`recordExposure`) and looked up (`recordReveal`, which starts the meetings again).
`knownEntryIds` is the words the learner marked as known, plus the words with a review card 21 days or
more out (`user_srs_state.interval_days`). Meeting a word never makes it known.

A course card gets its word (`srs_items.entry_id`) when the app starts, after the content import, and
only where the look-up is certain (`words/link.ts`). The same pass clears a link that is no longer
certain, holds the import turn, and does nothing without a dictionary. So restart the app after a
dictionary import. A word added from the popover or a conversation has the card `dict:<entry id>`,
shared by all learners, and each learner can have 5,000 of them.

A signed-in learner's `GET /api/word` also answers `learner`, their state of each word in it.
`POST /api/words/{exposure,reveal}` `{ entryId, senseKey? }`, `POST /api/words/known`
`{ entryId, known }`, `POST /api/words/deck` `{ entryId }`: signed in only.

## The tables on a word's page

`formTables` in `app/src/lib/server/dict/tables.ts` fills each cell with the forms listed under exactly that
cell's tags, `uncertain` ones left out, and never makes one. So archaic, rare, regional and other marked forms are not
shown. A noun, adjective or verb with any form has all the tables of its kind, with dashes in empty cells. A cell with several spellings shows the usual one first. A form that only another
word spelled the same has comes last with an asterisk, and only then the page explains it: `szó` (word) has `szavak`,
and `szók*` is the plural of the note `szó` (sol).
