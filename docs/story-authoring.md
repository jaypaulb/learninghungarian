# Story authoring

How to write a graded story: the procedure, the tools, the story file, the level check and the illustrations. You can follow this page without having seen the repository before.

> **A passing level check does not mean that the story is good or even right.** It proves words and word endings. It proves nothing about word order, idiom or naturalness, it believes your English glosses, and it believes the form you declare for a word if the dictionary has that form at all. **No story becomes `status: reviewed` without a language review by Codex** (step 9), with every finding judged by you.

## Writing a story

A story is one YAML file under `app/content/stories/<level>/`. You write the Hungarian and the English; the tools help with the rest. **The tools call no hosted model and need no key** (they use the local language service; audio, step 11, needs a key): you, the author, are a build agent (the story packages name the model), and you run Codex by hand in step 9.

Before the first story, make your branch and worktree as the [handbook](build-agent-handbook.md) says, read this page and the series bible, then set up once from the repository root:

```bash
scripts/dev-setup.sh --with-nlp --with-dictionary     # language service and full dictionary
source scripts/dev-env.sh && cd app                   # in every new shell; the commands below run in app/
```

One language service is enough: do not start a second, and stop yours when you are done, from the repository root (`test-stack.sh down` leaves it running):

```bash
source scripts/dev-env.sh && docker compose -p "lh-nlp-$LH_SLUG" -f docker-compose.yml --profile nlp down
```

Plan about ten stories per batch, with at most eight in one pull request. Before writing, plan the plot around the grammar the level allows. Six of the eight new pilot stories passed the level check on the first try that way. Choose names the speech check transcribes consistently or expect to find them on the listening list. It wrote the name `Lili` as “Lily”.

1. **Start the file.**

   ```bash
   npm run stories:new -- hol-a-hold --level A1 --series bedtime --title "Hol a hold?" --title-en "Where is the moon?" --position 1
   ```

   `Hol a hold?` means "where is the moon?". This writes `content/stories/A1/hol-a-hold.yaml` with `status: draft` and `version: 1`, and refuses a slug that exists at any level: the slug makes the story's `id`, which never changes once published. Add `--position <n>` for its place in the series.

   An unfinished file does not load, so while it is unfinished `content:import`, `content:qa` and the tests fail on it. Finish it, or keep it out of the folder.

2. **Write the sentences**, each with `id` (`s1`, `s2`, ...), `hu`, `en` and, in dialogue, `speaker: a` or `b`. Leave `tokens` out. A sentence is at most 250 characters.

3. **Write 3 to 5 questions** (`questions`), in English at A1 and in Hungarian from A2, and for a dialogue 3 to 5 useful `phrases`. The [smoke-test story](../app/content/stories/A1/smoke-test.yaml) shows every question type.

4. **Draft the tokens.**

   ```bash
   npm run stories:tokens -- content/stories/A1/hol-a-hold.yaml
   ```

   Every sentence without tokens gets one per word: `t`, `lemma`, `g` (the dictionary's first meaning) and `parts` where the endings divide cleanly. A recognised name gets `name: true` and no lemma, and a word without a meaning in the dictionary gets `(write the meaning) ??`. Sentences that have tokens are not touched: to draft one again, delete its `tokens`. It also lists the words that can be more than one dictionary word.

5. **Confirm every gloss and lemma in its sentence**, then remove that token's ` ??`. The dictionary's first meaning is often not the one in your sentence: `vár` can be "to wait" or "castle". Rewrite `g` as the short English that goes under this word here. Fix `lemma` and `parts` if wrong. `stories:check` fails while any `??` remains. Never remove the marks in bulk: a false gloss can pass every later check.

   Also set by hand: `name: true` on any name the draft missed, `sound: true` on sounds such as `miau` (miaow), `minutes`, and `newWords`.

6. **Run the level check and fix what it reports.**

   ```bash
   npm run stories:check -- content/stories/A1/hol-a-hold.yaml
   ```

   When it asks a question, answer as in [When it asks you something](#when-it-asks-you-something). For a word above the level, use an easier one; declare it in `newWords` only if the story is meant to teach it (aim for three uses where the story allows). Read the lists at the end of the report: they are what nobody has proved. Where a verb form has two readings and one is above the level, the check offers both as `tags: [...]` lines: copy the one you mean. `olvassa` is "reads it" or "let him or her read it".

7. **Run the content checks.**

   ```bash
   npm run content:qa
   ```

   Entries in `app/content/qa-names.txt` match their capitalisation. A sound word at the start of a sentence needs its own capitalised entry.

   It must end with 0 errors with the language service and the full dictionary; `PARTIAL` is not a pass ([content checks](content-authoring.md#content-checks-contentqa)).

8. **Read the story yourself**, aloud in your head, against [What makes a good graded story](#what-makes-a-good-graded-story) and the series bible.

9. **Have Codex review the story.** The owner's instruction of 2026-12-28 is to use one model reviewer, Codex. Until a native speaker reads the story, no other check is independent of the author.

   ```bash
   f=content/stories/A1/hol-a-hold.yaml
   npm run -s stories:review-prompt -- "$f" | codex exec - -s read-only > /tmp/review-codex.md
   ```

   For a later round, add `--decisions decisions.txt` after the story file. Use a UTF-8 text file with one line per finding in the form `finding | accepted or rejected | reason`. The prompt includes the file as written and asks the reviewer to reopen a rejected finding only for a new reason.

   Findings come as `sentence id | severity | problem | correction`. Judge every finding and record your decision and reason for the pull request. If unsure, check the dictionary or simplify the sentence. If Codex is rate-limited, keep the story at `status: draft`, complete steps 10 to 12, skip step 13 and say which review is missing in the pull request. A native speaker can review the text later in the review queue. Never set `community_verified` yourself.

10. **Fix, then check again.** Apply accepted fixes, raise `version` if this version has been imported anywhere real, and confirm the glosses of changed sentences again. Repeat steps 6 and 7 and **always run another review round after fixes**. The story is ready for audio and reviewed status when a round leaves no accepted `error`.

11. **Make the audio.** Only now, when the Hungarian is final: audio costs money from one budget for the whole project, and every changed sentence is bought again. Story sentences get **both voices**, so a story costs about twice the characters of its Hungarian (a `real-life` dialogue only once: [one voice for each speaker](#the-story-file)).

    ```bash
    npm run audio:generate -- --dry-run                    # characters and allowance; spends nothing
    npm run audio:generate -- --bundle <batch-name>        # needs ELEVENLABS_API_KEY and ffmpeg
    ```

    It generates every missing clip in `content/`, not only your story's, so read the dry run first (without the key it cannot show the allowance) and keep other unfinished stories out of the folder. Clips already in the manifest are not bought again. Keep your package within its character estimate (master plan section 12), run one generation at a time, and get the key as the handbook's "Secrets" section says. The guard refuses a run that would pass `AUDIO_QUOTA_SHARE` of the month's allowance ([Audio](content-authoring.md#audio)).

12. **Check the audio.**

    ```bash
    npm run audio:qa
    ```

    It transcribes the clips with ElevenLabs speech-to-text, so it needs `ELEVENLABS_API_KEY` and is billed: see "Checking the clips" under [Audio](content-authoring.md#audio). It exits successfully even when clips fail, so read `audio-qa-report.md` and find your story's clips. `flagged` means failed: `npm run audio:qa -- --regen --dry-run` shows what buying new takes would cost, and without `--dry-run` it buys up to 3 takes each. `listen` means a person has to hear it. List what is still `flagged` or `listen` in the pull request: a clip nobody has heard is not checked. The verdicts are only worth as much as the transcriber, which can mishear a good clip: listen before you pay for new takes. Then `npm run audio:push -- <batch-name>`, before the pull request. Never commit an MP3.

13. **Mark it reviewed.** Set `status: reviewed` and fill `provenance`, for example:

    ```yaml
    provenance:
      authoredBy: "<model>"
      validatedBy: "codex"
      validatedOn: "YYYY-MM-DD"
    ```

    Then run step 6 once more (it writes `hol-a-hold.pass`; only the check may write that file, never you) and `npm run content:import`, which refuses a reviewed story that still has a `??`, whatever its pass file says.

14. **Screenshots** of the story in the reader at 390 px and 1280 px wide, saved in `docs/screens/<package id>/`. Start the test stack and open `/read/<id>` (a draft is imported there). The reading area is behind `read` in `PUBLIC_FEATURES`, on in `scripts/dev-env.sh`; make nothing reachable with it off.

15. **Open the pull request.** Run `scripts/verify.sh` from the repository root. Commit by name the story, its `.pass` file and `app/audio-manifest.json`. In the pull request give the `stories:check` table and its lists, the `content:qa` summary, the `audio:qa` summary, and every review finding with your decision. Write Hungarian there as `magyar szó` (english meaning).

## What makes a good graded story

- **Concrete events** that can be pictured: someone loses something, looks for it, finds it. Something happens in every few sentences.
- **Short sentences**, one idea each. Stay under the check's warning: 8, 12, 18 and 25 words at A1, A2, B1 and B2.
- **Dialogue**, so that the learner meets questions and answers.
- **Some humour** or a small surprise. A story nobody wants to finish teaches nothing.
- **Aim for three uses of each new word** in different sentences where the story allows. Fewer uses trigger a warning.
- **Nothing that needs cultural knowledge the learner lacks.** If the point depends on a custom, the story shows the custom.
- English that says what the Hungarian says, naturally. The word-for-word help is the gloss's job.

## Length by level

| Level | Hungarian words | Reading time (`minutes`) |
|---|---|---|
| A1 | 60 to 150 | 1 to 3 |
| A2 | 150 to 300 | 3 to 5 |
| B1 | 300 to 500 | 4 to 7 |
| B2 | 500 to 800 | 6 to 10 |

Nothing enforces these; the check's report gives the word count.

## The series

`series` is one of `bedtime`, `budapest`, `real-life`, `hungary`, `classics` or `single`. A series has a bible, `app/content/stories/_series/<series>.md`, with its characters, the facts that must stay true and the tone. Read it before writing, and add what your story establishes. Folders beginning with `_` are never imported.

- [bedtime](../app/content/stories/_series/bedtime.md): an adult reading aloud to a small child.
- [budapest](../app/content/stories/_series/budapest.md): a family newly arrived in Budapest.
- [classics](../app/content/stories/_series/classics.md): retold folk tales and works by authors who died before 1956, each on its own.
- [hungary](../app/content/stories/_series/hungary.md): readers about the country, for the cultural knowledge exam at B1.
- [real-life](../app/content/stories/_series/real-life.md): two people in an everyday situation, always in two voices.
- `single` needs no bible.

## Rules

- **Never copy text from any source**, not a sentence (the two prototypes in the repository are the project's own and are ported as they are). A retelling is new sentences written from a plot, of a work whose author is out of copyright.
- **Never set `community_verified`.**
- Never write or edit a `.pass` file.
- A published story keeps its `id`. [Withdraw it](#withdrawing-a-story); never reuse the id for another story.

## The story file

One story is one file, `app/content/stories/<level>/<slug>.yaml`, with the level `A1`, `A2`, `B1` or `B2`. The exact rules are `storySchema` in `app/scripts/content-schema.mjs`; the types are in `app/src/lib/engine/story.ts`. `app/content/stories/A1/smoke-test.yaml` is a complete example.

| Field | What it is |
|---|---|
| `id` | `story-<slug>`, unique. |
| `title`, `titleEn` | The title in Hungarian and in English. |
| `level` | The same as the folder. |
| `series` | `bedtime`, `budapest`, `real-life`, `hungary`, `classics` or `single`. |
| `position` | Order in the series. Optional, 0 if left out. |
| `examTopic` | Only for a reader that prepares for the [cultural knowledge exam](exams/cultural-knowledge-exam.md#the-six-topics): its topic, one of `symbols` (national symbols and holidays), `history`, `literature-music`, `institutions`, `rights-duties`, `everyday-life` (Europe and Hungary in everyday life). List the source of every fact in `sources`. |
| `register` | `formal` (`ön`) or `informal` (`te`): how the two speak to each other, all the way through. Required in `real-life` and refused elsewhere. The review prompt shows it; it is not stored. |
| `version` | Raise it on any change a learner sees. The import stops on changed text with the same number (it does not compare `series`, `position`, `examTopic` or `minutes`). |
| `status` | `draft` (never shipped), `reviewed` or `community_verified`, as for lessons. The site shows “verified by a native speaker” once every sentence of the story is confirmed. That belongs to the wording, so new paragraph marks keep it. |
| `minutes` | Reading time. |
| `illustration` | Optional, [as below](#in-story-yaml). It must be in the image manifest. |
| `newWords` | Up to 8 dictionary forms the story introduces, either above the level or rare words on a theme list. Each must be the `lemma` of a token. |
| `newGrammar` | Tags above the level that the story uses on purpose. The check warns about each one. |
| `sources`, `provenance` | As for lessons. |
| `sentences` | See below. |
| `questions` | None, or 3 to 5: `id`, `type` (`mcq`, `dropdown` or `fill_blank`), `lang`, `payload` as in a lesson, optional `skills`. |
| `phrases` | None, or 3 to 5 useful phrases, each `n`, `hu` and `en`. `n` is the number of the phrase's review card: [see below](#the-number-of-a-phrase). |

For a word or phrase that needs more context than its gloss gives, add an optional `notes` list. Each note pairs Hungarian `hu` with a short English explanation `en`. The reader shows the notes below the text in both modes. The pair goes to native review together. Notes need no recording.

```yaml
notes:
  - hu: néni
    en: a polite word for an older woman
```

In tap mode, set `paragraph: true` on a sentence to start a new paragraph there. Once you mark any sentence, mark every break you want, including changes of speaker. The first sentence and any sentence with a picture always start a paragraph. Mark just the first sentence to keep an unillustrated story in one paragraph. One entry holds one speaker's turn, with the narrator's tag that belongs to it: a mark can only stand at the start of an entry, so a reply gets an entry of its own. When one speech runs over several sentences, mark only the first of them, even if each starts with a dash. Tap mode then shows the dash only once; in the text it stays. Without marks each of them looks like another speaker, so such a story needs marks. With no marks (or only `false`), the reader uses speaker changes, dialogue dashes and groups of up to five narrator sentences. Interlinear mode still shows one sentence at a time. Changing breaks needs a version bump but no new level check.

A sentence has an `id` (unique in the story), `hu`, `en`, `speaker` (`a`, `b` or left out for the narrator), optionally an `image` ([a picture above it](#in-story-yaml)) and `tokens`: one per word, in order, without punctuation. A token has:

| Field | What it is |
|---|---|
| `t` | The word as it stands in the sentence. |
| `g` | The English under it. **The check uses it to choose between meanings**, so write what the word means here. A `??` in it marks a draft that nobody has confirmed, and fails the check. |
| `lemma` | The dictionary form. Needed unless the token has `name` or `sound`. |
| `parts` | Optional: the word cut at its endings. They must join to `t`. |
| `name: true` | A name: capital letter, not counted as a word. |
| `sound: true` | A sound such as `miau` (miaow): not counted, no grammar check. |
| `pos`, `tags`, `checked` | Answers to the level check. Add them only where it asks. |

**Languages are stated, never guessed.** Hungarian: `title`, `newWords`, `hu`, `t`, `lemma`, `parts`. English: `titleEn`, `en`, `g`, `alt`, `translation`, `hint`. A question says it in `lang: { prompt: en, options: hu }`, with `hu` or `en`; `options` is needed for `mcq` and `dropdown`, and the answer of a `fill_blank` is always Hungarian. **The prompt is English at A1 and Hungarian from A2**; a story whose `lang.prompt` says otherwise does not load, so neither `stories:check` nor the import takes it. Nothing checks that the prompt really is in the language it states: that is for the reviewer. The content checks get the Hungarian from `hungarianStrings` of the `stories` content type.

**Audio.** Each sentence's `hu` needs its clip in both voices (in the series `real-life` one clip, in the voice of its speaker), and the import fails without it. It stores the clip's address with the sentence. The reader's player plays the clips in order, so each must make sense on its own. A phrase that no sentence of the story says needs its clip too: its review card plays the clip of exactly that text if there is one, or else the sentence that says it. Take phrases from the story, and they need no clip. `npm run audio:generate` makes the clips of the others.

**A real-life dialogue has two voices.** In the series `real-life` every sentence has a speaker: `a` is always the woman and `b` always the man, whichever voice the learner chose. Each line is bought once, in the voice of its speaker, so a dialogue costs about half as much as another story of its length. The reader, dictation, shadowing and the review cards of its phrases play that voice, and the reader's bar has no voice switch. In every other series `speaker` is only a label: the clips are in both voices and the learner chooses.

Two rules for the phrases of a dialogue: a phrase that both speakers say takes the voice of the one who says it first, and a phrase that no line says is bought in both voices and follows the learner's choice.

A sentence says a phrase when it has the same words with the same punctuation between them; capitals and the punctuation at the ends do not matter. `100 helyen` (in 100 places) is not in `a 100. helyen` (in 100th place), a question is only in a question, and a phrase that ends in a digit always needs its own clip. In a real-life dialogue a phrase that is a whole line, word for word, is always said by that line, also when it ends in a digit.

### The number of a phrase

Learners hold a phrase's review card and its schedule, so its `n` stays with it for good. Number the phrases 1, 2, 3 at first; the order of the list is free.

- **Correct a phrase** under its own number. Correct the Hungarian or the English, not both in one version: the import takes a phrase that changed in both for another one, and refuses it.
- **Add or replace a phrase** with a number that the story never used. The card of a phrase that left stays with the learners who have it.

The import refuses, and names the story and the phrases, where a number would put another text on a card: the number of a removed phrase, another phrase under a number in use, or a phrase that already has another number.

## The level check

```bash
scripts/dev-setup.sh --with-nlp --with-dictionary     # once
source scripts/dev-env.sh && cd app
npm run stories:check                                 # every story, drafts too
npm run stories:check -- content/stories/A1/x.yaml    # one
```

It refuses to run without the language service and the full dictionary. It runs when a story is checked, never when a page is shown, and asks the language service once per story. The import cannot run it (the server has neither at that moment). So a pass is written to `x.pass` beside `x.yaml`: **commit it with the story.** The import, and with it `scripts/verify.sh`, refuses a story that is `reviewed` or `community_verified` if its pass is missing or older than a change to:

- the story's level, `newWords`, `newGrammar`, and each sentence's Hungarian and tokens (not the English or the speaker);
- a level in `levels.tsv` or `grammar-levels.yaml`, or a word in `excluded.tsv`;
- a lesson phrase that the story contains.

When the running site starts (`docker-entrypoint.sh` sets `KEEP_REFUSED_CONTENT`), such a story, or one with a `??` gloss, does not stop it: the log says `WARN /read/<id> was NOT imported`, the story stays as it was last imported (a new one stays away), the import's summary counts it (`1 stories, 1 REFUSED (see WARN)`), and the rest of the content is imported.

Then run the check again. The record does not know the dictionary, which is not in git: after a `dict:import` with a new source, check every story again.

It looks at two things:

- **Words.** At least 95% of the words must be on the list for the level or lower (`content/wordlists/levels.tsv`), in `newWords`, or in a phrase that a lesson at the level teaches. A number has the easier of its level on the list and the level of its value ([Numbers](#numbers)). Digits count as A1.
- **Grammar.** No form may be above the level in `content/wordlists/grammar-levels.yaml`, unless it is in `newGrammar` or in a phrase that a lesson at the level teaches.

It also warns about long sentences (over 8, 12, 18 and 25 words at A1, A2, B1 and B2) and about a new word used fewer than three times.

### Numbers

A cardinal written as a word, such as `tíz` (10), `huszonkét` (22, before a noun) or `kétmillió` (two million), has **the easier of two levels: the one the word list gives it as a numeral, if it gives one, and the one its value gives (up to 100 A1, larger A2, as in the listening drills)**. So `ezer` (1,000) is A1 (the list), `ezerötszáz` (1,500) and `tízezer` (10,000) are A2 (their value), and `milliárd` (billion) is B1 (only the list knows it). Standing alone it needs no dictionary entry and no `checked`. A numeral by value is whatever `numberToWords` in `app/src/lib/engine/numbers-hu.ts` writes, the same spelling the drills use, up to 999,999,999. Its `lemma` must be a number of the same value. A case ending has its own level on top: `ezerért` (for a thousand) is B1. A form in `-kor`, such as `tízkor` (at ten), is worked out by the look-up and needs no `checked`. The ending is `temporal`, A2 (the first lesson that uses it), so an A1 story lists `temporal` under `newGrammar`.

Everything else is an ordinary word, judged by the word lists: ordinals such as `harmadik` (third), fractions such as `fél` (half), and `millió` (million) or `milliárd` (billion) by itself. `hat` (six, or to have an effect) and `hét` (seven, or week) are two words each, so your gloss decides.

### Which word a form is

A form can be in the dictionary more than once: `látható` (visible) is a word, and also a form of `lát` (to see). **The verdict comes from the spelling, the gloss, and `pos` and `tags` if given. It never depends on which of the entries you name as `lemma`.** In this order:

1. **A dictionary form that is on the level's list, taught by a lesson or in `newWords` is that word,** whatever it is made of. `lesz` (will be) is fine at A1, and `látható` from B1. Verbs in `-hat/-het` (may, can) are the exception: the list has them all as words, but the ending counts as grammar, except in `lehet` (it is possible).
2. **Otherwise, if the gloss fits a word the learner knows, that word decides,** ending included. `eszik` (eats) is A1 although a rare verb has the same form. `leszek` (I will be) is the future, B1, and `nagyobb` (bigger) is the comparative of `nagy` (big), B1.
3. **If the gloss fits no meaning in the dictionary, the form must be fair as every word it can be** (of those the lists know, where they know any), and the strictest reading wins. Use a word of the dictionary's meaning in `g`.

A word derived from another, such as `fordító` (translator) from `fordít` (to translate), is not known just because the other word is: below its own level it counts as a word off the list.

### When it asks you something

| It says | What to do |
|---|---|
| Not in the dictionary, only with other accents, or the dictionary is not sure | This is **neither "too hard" nor "fine"**. Correct the spelling or the `lemma`, or add `checked: "how you know it is right"`. The word then counts as known only if it is in `newWords` or a taught phrase, or the language service finds the same lemma and that lemma is on the list. |
| The dictionary has it as a form of another word, or has no such reading | Correct the `lemma` or the `tags`. `checked` does not help: it answers for what the dictionary lacks, never against what it has. |
| The word is at the level as one kind of word and not as another | Make `g` clearer, or add `pos`. `vár` is A1 as a verb (to wait) and B2 as a noun (castle). |
| One spelling, two forms, or the plain present and the command form are spelled the same | Add `tags` for the form you mean. `olvassa` is "reads it" (A2) and also "let him or her read it" (B1). |
| On the list of unsuitable words | Use another word, or declare it in `newWords`. |
| Marked as a name, but the dictionary has it as a word | Give it a `lemma`, or say in `checked` why it is a name here. |

### What the level check proves

For a story that passes:

- Every counted word, digits aside, is a dictionary reading of its spelling, for the lemma given, or is listed under "Only the author's word for these".
- At least 95% of them count as known: on the project's list at that level as the kind of word that the gloss points to, or in `newWords`, a taught phrase, or a number. The rest are listed.
- No word has a form that the dictionary, with certainty, gives only above the level, except a dictionary form that is itself on the list or taught (rule 1 above), a taught phrase, and what `newGrammar` declares. This covers endings and forms of single words: cases, possessives, tenses, moods, the definite conjugation, comparatives, participles, `-hat/-het` (may, can).

### What it cannot prove

**A pass does not mean that the story is easy enough. A person or Codex must still read it for the things below.**

- **Grammar that is not an ending.** Word order, subordinate clauses, `fog` (will) with an infinitive, postpositions, and idioms made of easy words pass unseen. Sentence length is only a warning.
- **A verb and its separated prefix** are two words to it: `keressük meg` (let's find it) is looked up as "look for" and a prefix, not as "find".
- **Meanings within one kind of word.** Levels belong to a spelling as a noun, a verb and so on. A rare meaning of an easy noun counts as easy.
- **A false English gloss.** `g` is trusted. `kávé` (coffee) glossed as "dog" passes, and a wrong `g` can point to the wrong word.
- **A declared form that exists but is not the one meant.** `tags` must be a reading the dictionary has (where it has a reliable one), but nothing proves that it is the right one here: `olvassa` declared as plain present passes at A2 even where the sentence is a command.
- **What the author states** in `pos`, `tags`, `checked`, `name`, `sound` and `newWords`. The report lists `checked` and `tags` answers, names and sound words. Read those lists.
- **What the language service chose**: `volt` (was) as past tense and not as a participle, and the endings of a word that the dictionary lacks. The report lists these under "Forms not proved". It never decides between the plain present and the command form: it takes `olvassa` for plain present even in `azt akarom, hogy olvassa` (I want him or her to read it).
- **Two-ending words** such as `könyvemet` (my book, as an object) are mostly not in the dictionary itself. Where the look-up works one out (`composed`), the check accepts the word, judges its endings (a possessive with a case ending is B1) and lists it as not proved. Where it does not, the word needs `checked` and the language service reads its endings.
- **The title, notes, questions and phrases.** They have no tokens, so neither their words nor their grammar are checked.
- **Whether the Hungarian is right, natural or suitable.** That is the review.
- **The levels themselves.** They are this project's own estimate ([word lists](word-engine/README.md#level-word-lists)). The grammar levels follow the course: a form has the level of the lesson that brings it in.

## Reading stories from the database

- `stories`, `story_sentences` (in order of `position`, with the tokens) and the questions in `exercises` (`story_id`, ids `<story id>:<question id>`).
- **A question that was removed stays in `exercises`, retired** (`retired_at`), because answers refer to it, and it never moves to another story. Always select `retired_at IS NULL`.
- Each phrase is a review card in `srs_items`, `phrase:<story id>:<n>`. `<n>` is the phrase's `n` ([The number of a phrase](#the-number-of-a-phrase)), and every card has sound. The card of a phrase that was removed, or of a withdrawn story, stays with the learners who have it.
- `story_lemmas` says which dictionary words a story uses and how often. An entry is the most frequent word with that spelling (and `pos`, if the token has one), so it is right for finding stories by word, not as a statement about meaning. It is empty until the content is imported into a database that already has the dictionary: after the first `dict:import`, run the content import again.
- Serve only stories that `live` (`app/src/lib/server/stories/stories.ts`) lets through, and lead a search engine or a published story only to those of `published`. Check the `/read` switch too (`isSwitchedOff('/read')`): nothing about stories may be reachable or listed while it is off. `recordAttempt` stores no answers to story questions while it is off.

### Withdrawing a story

Delete the file, or set it back to `status: draft`. As with [drills](content-authoring.md#removing-a-drill), the next import retires the story (`stories.retired_at`, with a warning): it leaves the list, the sitemap and the "Next story" links, its page is a 404, and neither progress nor answers to its questions are taken. Its rows stay in the database, because learners' progress and answers point at them. A file with the same id brings it back. Where drafts are imported (`IMPORT_DRAFTS=1`, development and tests), a draft is served, with its badge.

## Illustrations

The ten Codex samples in `docs/screens/R07/samples/` use the prompts from
`tools/illustrate/r07-samples.yaml`. They stay outside the manifest and are never
deployed. Get the owner's approval for the style before illustrating real stories.

Use Codex CLI and `uv`. The script asks the built-in image tool for a landscape
picture around 4:3, with the fixed style in `tools/illustrate/make.py`. Use
`--via antigravity` only for the fallback (`agy`). Never use a local model or the
workstation’s graphics card. Follow [the terms](licences.md) and never present
the output as made by a person.

### Making pictures

1. Write a prompt file, a YAML list. The file's name becomes the bundle name, so use
   a new name (a-z, 0-9, `-`) for each batch:

   ```yaml
   - id: cat-on-roof            # file name
     alt: A cat sitting on a tiled roof under a crescent moon.
     prompt: A small orange cat sitting on a tiled rooftop at night, a crescent moon above.
   ```

   Describe the scene only. Leave out project names, site addresses and owner names. Do not ask for text, real people or brands.

2. From the repository root:

   ```bash
   uv run tools/illustrate/make.py <prompt file>
   ```

   This writes `app/static/img/stories/<id>.webp` (800 px wide, under 100 kB) and records
   each picture in `app/image-manifest.json`. `--folder exams` uses another folder.
   `--out <dir>` writes somewhere else and records nothing, for trying prompts out.

   An unchanged prompt in the manifest is skipped. Pull missing files with
   `npm run assets:pull -- img` in `app/`. Each request costs and cannot reproduce
   an approved picture. A failed call gets one retry, then the batch continues
   and reports failures on exit.

3. **Look at every picture.** Check the people and objects against the alt text,
   including counts and limbs. Reject text, letters, numbers, signs and logos.
   Adjust the prompt and use `--only <id>` to replace a picture.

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
  seed: 0  # required by the content schema only
```

A sentence takes the same four keys under `image`. The reader shows that picture above the sentence, and the reading-aloud
view of the bedtime stories keeps it on the screen until the next one, so give the first sentence a picture. On an upright
phone that view cuts the sides off: only the middle 70% of the width is sure to be seen, so keep the characters there. The
alt text must not give away what the story has not told yet.

```yaml
  - id: s1
    hu: "..."
    en: "..."
    image:
      file: stories/cat-on-roof.webp
      alt: A cat sitting on a tiled roof under a crescent moon.
      prompt: A small orange cat sitting on a tiled rooftop at night.
      seed: 0
    tokens: [...]
```

The importer checks both with
`requireIllustration(loadImageManifest(), story.illustration, context)` from
`app/scripts/image-manifest.mjs`. Like `requireAudio`, it reads only the manifest, so
the picture need not be on the machine, and it fails with the file's name when the
picture is not listed. The shape alone is `illustrationSchema` in
`content-schema.mjs`. The manifest checksum identifies the approved file.

### Tests

```bash
uv run --no-project --with pillow --with pyyaml python -m unittest discover -s tools/illustrate
```

## Story podcast (draft, off by default)

Wait for release 6 (#186), the listening check and the owner’s approval before publishing. See [the terms and open questions](licences.md#podcast-feed). No directory submission is part of this build.

### Test five stories on a phone

Use a worktree with `scripts/dev-setup.sh` complete and access to the private audio bundles. From its root, fetch the recordings once if missing.

```bash
(cd app && npm run audio:pull)
```

On the shared development host, build the sample and start this worktree’s test stack through the gate. This replaces any test stack running in this worktree. Leave the production switches alone.

```bash
gate="$HOME/Documents/magyarul-expansion-epic/queue-and-follow.sh"
log=$(mktemp /tmp/podcast-sample.XXXXXXXX)
HOST_LOW=1 "$gate" start "$log" bash -ec '
  source scripts/dev-env.sh
  export PODCAST_DIR="$LH_ROOT/app/dist-audio/sample"
  (cd app && npm run podcast:build -- 5)
  PUBLIC_FEATURES=read,podcast scripts/test-stack.sh up
'
"$gate" wait "$log"
```

If still queued, repeat `"$gate" wait "$log"` until the last line says `GATE EXIT 0`. From another shell in the same worktree, print the two subscription URLs and check each returns five items. Keep the same `LH_PORT` override in both shells if you set one.

```bash
source scripts/dev-env.sh
for feed in "$ORIGIN/podcast.xml" "$ORIGIN/podcast.xml?voice=m"; do
  printf '%s\n' "$feed"
  curl -fsS "$feed" | grep -c '<item>'
done
```

The first URL is the female feed and the second is male. Paste either printed URL into the podcast app’s **Add by URL** field. Use a client that fetches HTTP feeds directly on the device. The test stack trusts a sign-in header, so keep it bound to loopback. On a USB-connected Android phone or local Android emulator, forward the same port before subscribing so the feed and all absolute enclosure links reach the host. With one connected device, in the second shell run

```bash
adb reverse "tcp:$LH_PORT" "tcp:$LH_PORT"
```

After testing, remove the forwarding if used and stop the stack.

```bash
adb reverse --remove "tcp:$LH_PORT"
```

```bash
scripts/test-stack.sh down
```

### Release build

For a complete build use `npm run podcast:build -- --all`. This offline build needs the imported database, ffmpeg and ffprobe. It reads sentence URLs in story order, verifies each clip against the audio manifest and inserts 400 ms between sentences. Dialogue speakers keep their original voices. The result is a separate `episodes.json` and checksum-named MP3s under `PODCAST_DIR` (default `dist-audio/podcast`). Each run replaces that directory’s episode list. Keep samples separate. The server reloads the list and reviewed story metadata when the modification time of `episodes.json` changes. Rebuild after importing, changing or retiring stories or replacing clips. A missing list returns 404 and logs the path once until recovery.

For an approved release, mount the complete directory read-only at `/app/dist-audio/podcast` in the app container, outside static files. Add `podcast` to `NYOLC_PUBLIC_FEATURES` alongside `read` and restart. Without `read`, story links are omitted. Removing `podcast` and restarting hides the page, feeds and enclosures. Copies listeners already downloaded cannot be recalled.

`/podcast.xml` defaults to the female voice. Use `?voice=m` for the male voice. Above 100 stories the subscription page also lists each level, for example `/podcast.xml?voice=m&level=A2`. Both all-level feeds remain available. Episodes use the review date because stories have no publication timestamp. Story IDs break ties. Retired, draft and stale versions are excluded.
