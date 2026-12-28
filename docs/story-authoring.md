# Story authoring

This page holds the story file, the level check and the illustrations. How stories are written is added by the story packages.

## The story file

One story is one file, `app/content/stories/<level>/<slug>.yaml`, with the level `A1`, `A2`, `B1` or `B2`. The exact rules are `storySchema` in `app/scripts/content-schema.mjs`; the types are in `app/src/lib/engine/story.ts`. `app/content/stories/A1/smoke-test.yaml` is a complete example.

| Field | What it is |
|---|---|
| `id` | `story-<slug>`, unique. |
| `title`, `titleEn` | The title in Hungarian and in English. |
| `level` | The same as the folder. |
| `series` | `bedtime`, `budapest`, `real-life`, `hungary`, `classics` or `single`. |
| `position` | Order in the series. Optional, 0 if left out. |
| `version` | Raise it on any change a learner sees, or the import stops. |
| `status` | `draft` (never shipped), `reviewed` or `community_verified`, as for lessons. |
| `minutes` | Reading time. |
| `illustration` | Optional, [as below](#in-story-yaml). It must be in the image manifest. |
| `newWords` | Up to 8 dictionary forms above the level that the story introduces. Each must be the `lemma` of a token. |
| `newGrammar` | Tags above the level that the story uses on purpose. The check warns about each one. |
| `sources`, `provenance` | As for lessons. |
| `sentences` | See below. |
| `questions` | None, or 3 to 5: `id`, `type` (`mcq`, `dropdown` or `fill_blank`), `lang`, `payload` as in a lesson, optional `skills`. |
| `phrases` | None, or 3 to 5 useful phrases, each `hu` and `en`. |

A sentence has an `id` (unique in the story), `hu`, `en`, `speaker` (`a`, `b` or left out for the narrator) and `tokens`: one per word, in order, without punctuation. A token has:

| Field | What it is |
|---|---|
| `t` | The word as it stands in the sentence. |
| `g` | The English under it. **The check uses it to choose between meanings**, so write what the word means here. |
| `lemma` | The dictionary form. Needed unless the token has `name` or `sound`. |
| `parts` | Optional: the word cut at its endings. They must join to `t`. |
| `name: true` | A name: capital letter, not counted as a word. |
| `sound: true` | A sound such as `miau` (miaow): not counted, no grammar check. |
| `pos`, `tags`, `checked` | Answers to the level check. Add them only where it asks. |

**Languages are stated, never guessed.** Hungarian: `title`, `newWords`, `hu`, `t`, `lemma`, `parts`. English: `titleEn`, `en`, `g`, `alt`, `translation`, `hint`. A question says it in `lang: { prompt: en, options: hu }`, with `hu` or `en`; `options` is needed for `mcq` and `dropdown`, and the answer of a `fill_blank` is always Hungarian. The content checks get the Hungarian from `hungarianStrings` of the `stories` content type.

**Audio.** Each `hu` needs its clip in both voices. The import fails without it.

## The level check

```bash
scripts/dev-setup.sh --with-nlp --with-dictionary     # once
source scripts/dev-env.sh && cd app
npm run stories:check                                 # every story, drafts too
npm run stories:check -- content/stories/A1/x.yaml    # one
```

It refuses to run without the language service and the full dictionary. It runs when a story is checked, never when a page is shown, and asks the language service once per story. The import cannot run it (the server has neither at that moment). So a pass is written to `x.pass` beside `x.yaml`: **commit it with the story.** The import, and with it `scripts/verify.sh`, refuses a story that is `reviewed` or `community_verified` if its pass is missing or older than a change to:

- the story's level, sentences, tokens, `newWords` or `newGrammar`;
- a level in `levels.tsv` or `grammar-levels.yaml`, or a word in `excluded.tsv`;
- a lesson phrase that the story contains.

Then run the check again. The record does not know the dictionary, which is not in git: after a `dict:import` with a new source, check every story again.

It looks at two things:

- **Words.** At least 95% of the words must be on the list for the level or lower (`content/wordlists/levels.tsv`), in `newWords`, or in a phrase that a lesson at the level teaches. Digits and numbers up to 99 count as A1, hundreds as A2.
- **Grammar.** No form may be above the level in `content/wordlists/grammar-levels.yaml`, unless it is in `newGrammar` or in a phrase that a lesson at the level teaches.

It also warns about long sentences (over 8, 12, 18 and 25 words at A1, A2, B1 and B2) and about a new word used fewer than three times.

### Which word a form is

A form can be in the dictionary more than once: `látható` (visible) is a word, and also a form of `lát` (to see). **The verdict comes from the spelling, the gloss, and `pos` and `tags` if given. It never depends on which of the entries you name as `lemma`.** In this order:

1. **A dictionary form that is on the level's list, taught by a lesson or in `newWords` is that word,** whatever it is made of. `lesz` (will be) is fine at A1, and `látható` from B1. Verbs in `-hat/-het` (may, can) are the exception: the list has them all as words, but the ending counts as grammar, except in `lehet` (it is possible).
2. **Otherwise, if the gloss fits a word the learner knows, that word decides,** ending included. `eszik` (eats) is A1 although a rare verb has the same form. `leszek` (I will be) is the future, B1, and `nagyobb` (bigger) is the comparative of `nagy` (big), B1.
3. **If the gloss fits no meaning in the dictionary, the form must be fair as every word it can be,** and the strictest reading wins. Use a word of the dictionary's meaning in `g`.

A word made in a way that no lesson teaches, such as `fordító` (translator) from `fordít` (to translate), is not known just because the other word is: below its own level it counts as a word off the list.

### When it asks you something

| It says | What to do |
|---|---|
| Not in the dictionary, only with other accents, or the dictionary is not sure | This is **neither "too hard" nor "fine"**. Correct the spelling or the `lemma`, or add `checked: "how you know it is right"`. The word then counts as known only if the language service finds the same lemma and that lemma is on the list. |
| The dictionary has it as a form of another word, or has no such reading | Correct the `lemma` or the `tags`. `checked` does not help: it answers for what the dictionary lacks, never against what it has. |
| The word is at the level as one kind of word and not as another | Make `g` clearer, or add `pos`. `vár` is A1 as a verb (to wait) and B2 as a noun (castle). |
| One spelling, two forms, or the plain present and the command form are spelled the same | Add `tags` for the form you mean. `olvassa` is "reads it" (A2) and also "let him or her read it" (B1). |
| On the list of unsuitable words | Use another word, or declare it in `newWords`. |
| Marked as a name, but the dictionary has it as a word | Give it a `lemma`, or say in `checked` why it is a name here. |

### What the level check proves

For a story that passes:

- Every counted word is a dictionary reading of its spelling, for the lemma given, or is listed under "Only the author's word for these".
- At least 95% of them are on the project's list at that level, as the kind of word that the gloss points to. The rest are listed.
- No word has a form that the dictionary, with certainty, gives only above the level, except a dictionary form that is itself on the list or taught (rule 1 above). This covers endings and forms of single words: cases, possessives, tenses, moods, the definite conjugation, comparatives, participles, `-hat/-het` (may, can).

### What it cannot prove

**A pass does not mean that the story is easy enough. A person or a second model must still read it for the things below.**

- **Grammar that is not an ending.** Word order, subordinate clauses, `fog` (will) with an infinitive, postpositions, and idioms made of easy words pass unseen. Sentence length is only a warning.
- **A verb and its separated prefix** are two words to it: `keressük meg` (let's find it) is looked up as "look for" and a prefix, not as "find".
- **Meanings within one kind of word.** Levels belong to a spelling as a noun, a verb and so on. A rare meaning of an easy noun counts as easy.
- **A false English gloss.** `g` is trusted. `kávé` (coffee) glossed as "dog" passes, and a wrong `g` can point to the wrong word.
- **A declared form that exists but is not the one meant.** `tags` must be a reading the dictionary has, but nothing proves that it is the right one here: `olvassa` declared as plain present passes at A2 even where the sentence is a command.
- **What the author states** in `pos`, `tags`, `checked`, `name`, `sound` and `newWords`. The report lists `checked` and `tags` answers, names and sound words. Read those lists.
- **What the language service chose**: `volt` (was) as past tense and not as a participle, and the endings of a word that the dictionary lacks. The report lists these under "Forms not proved". It never decides between the plain present and the command form: it takes `olvassa` for plain present even in `azt akarom, hogy olvassa` (I want him or her to read it).
- **Two-ending words** such as `könyvemet` (my book, as an object) are mostly not in the dictionary itself. Where the look-up works one out (`composed`), the check accepts the word, judges its endings (a possessive with a case ending is B1) and lists it as not proved. Where it does not, the word needs `checked` and the language service reads its endings.
- **The title, questions and phrases.** They have no tokens, so neither their words nor their grammar are checked.
- **Whether the Hungarian is right, natural or suitable.** That is the review.
- **The levels themselves.** They are this project's own estimate ([word lists](word-engine/README.md#level-word-lists)). The grammar levels follow the course: a form has the level of the lesson that brings it in.

## Reading stories from the database

- `stories`, `story_sentences` (in order of `position`, with the tokens) and the questions in `exercises` (`story_id`, ids `<story id>:<question id>`).
- **A question that was removed stays in `exercises` with its old `content_version`**, because answers refer to it, and it never moves to another story. Always select `exercises.content_version = stories.content_version`.
- `story_lemmas` says which dictionary words a story uses and how often. An entry is the most frequent word with that spelling (and `pos`, if the token has one), so it is right for finding stories by word, not as a statement about meaning. It is empty until the content is imported into a database that already has the dictionary: after the first `dict:import`, run the content import again.
- Orphans: a story whose file is gone stays in the database, and the import warns. List by `status`, and check the `/read` switch (`isSwitchedOff('/read')`): nothing about stories may be reachable or listed while it is off. `recordAttempt` stores no answers to story questions while it is off.

## Illustrations

**The style is not approved yet.** The owner checks the ten samples first
(`docs/screens/R07/samples/`, made from `tools/illustrate/r07-samples.yaml` with
`--out`, so they are not in the manifest and are never deployed). Do not illustrate
real stories before that.

Pictures are made on the workstation with FLUX.2 [klein] 4B (Apache 2.0, see
[licences.md](licences.md)) by `tools/illustrate/make.py`. The style, size and model
revision are fixed at the top of that script, and only there.

### What you need

- `uv`, and a 24 GB graphics card. Before the model, and before each part of it goes
  onto the card, the script looks at the card: while others hold more than 4 GB, it
  waits and says so. Ctrl+C stops it.
- About 16 GB of disk for the model, kept in `~/.cache/magyarul/illustrate/`. The first
  run downloads it (`HF_HOME` moves it). The four weight files are checked against the
  SHA-256 sums in `make.py` on every run.

### Making pictures

1. Write a prompt file, a YAML list. The file's name becomes the bundle name, so use
   a new name (a-z, 0-9, `-`) for each batch:

   ```yaml
   - id: cat-on-roof            # file name
     seed: 101                  # the same seed and prompt give the same picture
     alt: A cat sitting on a tiled roof under a crescent moon.
     prompt: A small orange cat sitting on a tiled rooftop at night, a crescent moon above.
   ```

   Describe the scene only. Do not ask for text, real people or brands.

2. From the repository root:

   ```bash
   uv run tools/illustrate/make.py <prompt file>
   ```

   This writes `app/static/img/stories/<id>.webp` (800 × 600, under 100 kB) and records
   each picture in `app/image-manifest.json`. `--folder exams` uses another folder.
   `--out <dir>` writes somewhere else and records nothing, for trying prompts out.

3. **Look at every picture.** Check for extra or missing limbs, garbled text and a scene
   that does not match the prompt. For a bad one, change its seed (or prompt) in the
   file and run again with `--only <id>`.

4. Upload the files and check, from `app/`:

   ```bash
   npm run assets:push -- img <bundle>
   npm run assets:verify -- img
   ```

   The pictures stay out of git, in bundles on the private assets repository, exactly
   like audio. `npm run assets:pull -- img` fetches them on another machine. A push
   replaces the bundle's archive. Never make a bundle public. Commit the prompt file
   and `app/image-manifest.json`.

### In story YAML

```yaml
illustration:
  file: stories/cat-on-roof.webp   # the key in image-manifest.json; served from /img/
  alt: A cat sitting on a tiled roof under a crescent moon.   # required
  prompt: A small orange cat sitting on a tiled rooftop at night.
  seed: 101
```

The importer checks it with
`requireIllustration(loadImageManifest(), story.illustration, context)` from
`app/scripts/image-manifest.mjs`. Like `requireAudio`, it reads only the manifest, so
the picture need not be on the machine, and it fails with the file's name when the
picture is not listed. The shape alone is `illustrationSchema` in
`content-schema.mjs`. The same seed
gives the same picture on the same card, driver and library versions; on other hardware
it can differ slightly. The manifest's checksum is what counts, so a picture that has
been approved is pulled, not remade.

### Tests

```bash
uv run --no-project --with pillow --with pyyaml python -m unittest discover -s tools/illustrate
```
