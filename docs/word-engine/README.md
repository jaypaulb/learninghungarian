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
CC BY-SA 4.0). `scripts/dev-setup.sh --with-dictionary` downloads and imports the full file
(cached in `~/.cache/magyarul/`; delete the file there to get a newer one).

## The imported data

| | |
|---|---|
| Release asset (private `learninghungarian-assets`) | `data-wiktionary-hu-2026-10-30` |
| Contents | the lines of the raw extract with `lang_code` `hu`, unchanged |
| Extracted | 2026-10-30, from the enwiktionary dump of 2026-10-01 |
| Entries in the file | 78,895 |
| Rows after import | 77,180 words, 2,258,658 forms |
| Forms flagged `uncertain` | 1,768 |
| Forms with an unmapped tag | 227 |

## What later packages can rely on

- **`dict_entries.id` is stable.** An import updates words by (`lemma`, `pos`) and keeps their id,
  `freq_rank` and `level`. A word that left the source is not deleted: `retired_at` is set (and cleared
  if it returns). Store references to `id`; hide retired words from search and drills, but keep showing
  them where a learner already has them.
- **Words spelled alike with the same part of speech are one entry** (`vesz` is both "take" and "be
  lost"; their meanings and forms are together). Anything that needs one particular sense must wait
  for a sense-level key.
- **`dict_forms` has no stable identity.** Its key is (`form`, `entry_id`, `tags`); do not reference rows.
- **Check `uncertain`** before showing an analysis ([tags.md](tags.md#trust-dict_formsuncertain)).

`freq_rank` and `level` come from the level word lists, below.

## Level word lists

**The levels are this project's own estimate**, not an official or checked grading. No open graded
word list for Hungarian exists.

`app/content/wordlists/levels.tsv` (`lemma`, `pos`, `rank`, `level`, `source`; CC BY-SA 4.0) is
committed. `npm run dict:import` copies it onto the dictionary after every run, so a fresh import
keeps ranks and levels. Code that grades text uses `allowedLemmas(level)` in
`app/src/lib/server/dict/levels.ts`, which reads the file, not the database.

A word's level is the lowest of:

1. the level of the first course lesson that teaches it as a `vocab:` item (`course`);
2. A1 if it is in a theme list, `app/content/wordlists/themes/*.txt` (`theme`);
3. its frequency rank: 1 to 600 A1, to 1,500 A2, to 3,000 B1, to 5,000 B2 (`frequency`).

**Rank.** Each form in [FrequencyWords](https://github.com/hermitdave/FrequencyWords) `hu_50k.txt`
(film and TV subtitles) is looked up among the dictionary's words and forms. Where one spelling can
be several words, the language service's lemma and part of speech of the bare form decide. Pages
Wiktionary has for a mere inflected form ("barátom", my friend) do not count as words. With the
dictionary of 2026-10-30, 93.32% of the file's total count was assigned (6.16% not in the
dictionary, mostly names; 0.51% ambiguous and unresolved), and 10,882 words got a rank.

**Where it can be wrong.**

- Subtitles are talk from films: swearing, police and violence words rank high (`kurva`, a strong
  swear word, is A1), and bookish or classroom words rank low. Nothing filters swear words.
- A bare form has no context, so the service sometimes picks the wrong homograph, and the count
  then goes to the wrong word or part of speech (the solfège note `mi` ranks 311, from forms of
  `mi` (we, what)).
- A course or theme word is matched to the homograph whose meaning shares an English word with the
  lesson's; with no such match, every homograph gets the level.
- `allowedLemmas` works on spellings: if one homograph is A1, the spelling is allowed at A1.
- Phrases taught as `vocab:` items, and names, get no level from frequency.

**Rebuilding** (after the course, a theme list or the dictionary changes):

```bash
scripts/dev-setup.sh --with-nlp --with-dictionary
source scripts/dev-env.sh && cd app && npm run dict:levels
```

The frequency file is downloaded to `~/.cache/magyarul/`. Commit the new `levels.tsv`; on the
production host `npm run dict:import` then applies it.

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

**Inflected-form pages.** The tables also hold Wiktionary's pages such as `házakban` ("inessive
plural of ház") as words. A look-up drops such a row when the word it points to is a candidate.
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
