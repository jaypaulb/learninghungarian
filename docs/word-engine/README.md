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

| | |
|---|---|
| Release asset (private `learninghungarian-assets`) | `data-wiktionary-hu-2026-10-30` |
| Contents | the lines of the raw extract with `lang_code` `hu`, unchanged |
| Extracted | 2026-10-30, from the enwiktionary dump of 2026-10-01 |
| Entries in the file | 78,895 |
| Rows after import | 46,902 words, 2,252,103 forms (30,278 pages for a single inflected form left out) |
| Forms flagged `uncertain` | 1,773 |
| Forms with an unmapped tag | 232 |

## What later packages can rely on

- **`dict_entries.id` is stable.** An import updates words by (`lemma`, `pos`) and keeps their id,
  `freq_rank` and `level`. A word that left the source is not deleted: `retired_at` is set (and cleared
  if it returns). Store references to `id`; hide retired words from search and drills, but keep showing
  them where a learner already has them.
- **Words spelled alike with the same part of speech are one entry** (`vesz` is both "take" and "be
  lost"; their meanings and forms are together). Anything that needs one particular sense must wait
  for a sense-level key.
- **A page for one inflected form is not an entry.** The source has pages such as "inessive plural of
  `ház`"; the importer (`formPageOf`) leaves them out and adds any spelling the word's own table lacks
  to the word. A page with its own inflection table (comparatives, verbal nouns) is a word and stays.
- **Read through `app/src/lib/server/dict/live.ts`** (`liveEntries`, `liveForms`), which leaves out
  retired words. A query of your own must filter `retired_at IS NULL`; a retired word keeps its forms.
- **`dict_forms` has no stable identity.** Its key is (`form`, `entry_id`, `tags`); do not reference rows.
- **Check `uncertain`** before showing an analysis ([tags.md](tags.md#trust-dict_formsuncertain)).

`freq_rank` and `level` come from the level word lists, below.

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
dictionary, mostly names; 0.51% ambiguous and unresolved), and 11,711 words got a rank.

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
  also lets through `vár` (castle), which is B2. Story checks need to know this.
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

**What is kept.** A sentence and its oldest acceptable translation, when all of this holds:

- both have a named author who calls themselves a native speaker, or a member marked the sentence OK;
- nobody rated either "not OK", and neither is tagged as rude, sexual, wrong, dated or a word game;
- 3 to 12 words, a whole sentence, no digits or links; hunspell knows every word;
- every word resolves to a dictionary word, and every word has a level (by spelling, as `allowedLemmas`);
  a detached verbal prefix (`meg`) counts as part of its verb;
- no word of `content/wordlists/blocklist.txt` or `excluded.tsv`, in either language.

For each of the 5,000 highest-ranked words up to five sentences are chosen, easiest and shortest
first, one round per word at a time, 15,000 at most. A word's sentence may be chosen for another word,
so `examplesFor` can have more than five.

**Certain and suggested links.** A link is certain only when the spelling has exactly one reliable
entry in the dictionary. Otherwise the language service's reading is stored as a suggestion, which
`examplesFor` leaves out unless asked (`{ suggestions: true }`). Common homographs (`a`, `egy`, `az`)
therefore have only suggestions.

**Where it can be wrong.** The filter does not read meaning: violent or gloomy sentences pass, and so
can a clumsy translation. Names are mostly not in the dictionary, so most sentences with names are out.

**Rebuilding** (after the dictionary, the levels or a list changes; delete
`~/.cache/magyarul/tatoeba/*.bz2 *.csv` first for a newer export):

```bash
scripts/dev-setup.sh --with-nlp --with-dictionary
source scripts/dev-env.sh && cd app && npm run dict:sentences -- --sample
```

The full corpus is written to `~/.cache/magyarul/tatoeba/` and kept as a release asset of the private
assets repository (`data-tatoeba-hu-en-2026-12-28`); `--sample` rewrites the committed
`scripts/dict/sample-sentences.jsonl`. To load a corpus: `npm run dict:sentences:import -- --file <path>`.
The first analysis takes about eight minutes; it is cached, and a rebuild takes half a minute.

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

The candidates come in a stable order (except that the model's choice moves to the front): reliable analyses first, then by frequency rank, archaic and dialectal last, then by word, part of speech and tags. Retired words are never
returned. `source: 'auto'` is the service's guess for a word that none of the candidates match; it has
no meanings and no `entryId`.

`{ found: false }` means "not in our dictionary", never "not Hungarian". Many correct forms are
missing, among them possessives with a case ending such as `könyvemet` (my book, as an object).

The model is often wrong about a bare homograph: it reads `vár` in `A vár szép.` (the castle is
beautiful) as the verb "waits", and the verbal prefix `meg` as "and". That is why it is never certain.

**Inflected-form pages.** The import leaves most of Wiktionary's pages such as `házakban` ("inessive
plural of ház") out. Some stay (those with a table of their own, or whose word is missing). A look-up drops such a row when the word it points to is a candidate.
Otherwise it returns it with `formOf: ['ház']`: never certain, no `entryPath`, and not a headword
(show "a form of ház"). Search and drills must filter these rows themselves.

**Service calls.** None without a context, and none for a form with one reading. Otherwise one per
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
  lemma, pos, tags, uncertain, glosses /* first three */, level, entryId, entryPath,
  candidates: [{ entryId, lemma, pos, tags, uncertain, formOf?, glosses, level, entryPath }] }
```

`entryPath` (`/dictionary/<lemma>`) exists only while the dictionary area is switched on.
