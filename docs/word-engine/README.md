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

`freq_rank` and `level` are empty until package W03.

## Looking a word up

`app/src/lib/server/dict/lookup.ts` has the server's two calls. Use them; do not query the tables
again for this.

- `candidates(form)`: every reading of a spelling, and `accentInsensitive` if it only matched with
  accents and capitals ignored. A capitalised word matches both spellings.
- `resolve(form, context?, offset?)`: the same, with one reading picked. `offset` is where the form
  starts in `context`. `certain` is true for a single reading, or one the language service's analysis
  of the sentence picked. It is false for uncertain analyses and accent-insensitive matches.

The candidates come in a stable order: certain analyses first, then by frequency rank (empty until
W03), archaic and dialectal last, then by word, part of speech and tags. Retired words are never
returned. `source: 'auto'` is the service's guess for a word that none of the candidates match; it has
no meanings and no `entryId`.

`{ found: false }` means "not in our dictionary", never "not Hungarian". Many correct forms are
missing, among them possessives with a case ending such as `könyvemet` (my book, as an object).

**Do not treat `certain` as proof.** The service's model is often wrong about a bare homograph: it
reads `vár` in `A vár szép.` (the castle is beautiful) as the verb "waits". Show `candidates` too.

**Inflected-form pages.** The tables also hold Wiktionary's pages such as `házakban` ("inessive
plural of ház") as words. A look-up drops such a row when the word it points to is a candidate.
Search and drills must filter them themselves.

**Service calls.** None without a context, and none for a form with one reading. Otherwise one per
distinct sentence, however many of its words are asked about; so a page of text costs nothing until a
word is tapped, and at most one call per sentence. At most four calls wait at a time: beyond that, or
if the service fails, the answer comes from the dictionary with `certain: false`. Results (5,000) and
analyses (500) are cached in memory: **restart the app after a dictionary import.**

### `GET /api/word`

Public and read-only. `?form=nyúl&context=A kertben ül egy nyúl.&offset=17`; `context` (500
characters at most) and `offset` are optional. 120 requests a minute per address, then 429. A bad
parameter is 400.

```ts
{ found: false, form }
// or
{ found: true, form, certain, source: 'dictionary' | 'auto', accentInsensitive,
  lemma, pos, tags, uncertain, glosses /* first three */, level, entryId, entryPath,
  candidates: [{ entryId, lemma, pos, tags, uncertain, glosses, level, entryPath }] }
```

`entryPath` (`/dictionary/<lemma>`) exists only while the dictionary area is switched on.
