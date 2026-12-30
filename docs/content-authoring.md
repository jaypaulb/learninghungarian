# Content Authoring Guide — magyarul.nyolc.cc

How to create lessons, exercises, and assessments for the platform. This is
the distilled experience of authoring the first 17 lessons (A1 complete + A2
started), including everything the MoE reviews and production caught.

## The pipeline at a glance

```
YAML in app/content/  ──►  npm run audio:generate  ──►  npm run content:import
      │                        (ElevenLabs TTS → MP3)          (validate + upsert to Postgres)
      ▼
  MoE validation (Codex cross-check)  ──►  status: reviewed  ──►  merge → local image build → HAL
```

Content ships **inside the Docker image**: code, schema, content and the audio
manifest move together. The importer runs on container start. Audio files live
outside git (see [Audio](#audio)).

## Directory layout

```
app/content/
├── A1/                        # one directory per CEFR tier (A1..C2)
│   ├── _assessment.yaml       # the tier's milestone checkpoint (optional)
│   ├── foundation/            # one directory per module
│   │   ├── _module.yaml       # module metadata
│   │   └── alphabet.yaml      # one file per lesson
│   └── everyday/
├── A2/
└── drills/                    # one file per drill, see "Drills"
```

The same texts in another language are in `app/i18n/<language>/`, see "Other languages".

## Adding a content type

The importer and audio discovery only read folders that a content type claims. An unclaimed folder directly under `app/content/` stops the import (and so the production container's start), so a typo cannot be silently ignored. `course` claims `A1` to `C2`, `exams` claims `exams`, `stories` claims `stories` (see [story-authoring](story-authoring.md)), `wordlists` claims `wordlists` (the level lists, see [word-engine](word-engine/README.md#level-word-lists)), `cultural` claims `cultural` and `citizenship` ([Exam topics](#exam-topics)), `drills` claims `drills` and `grammar` claims `grammar`.

To add a kind of content, give it its own folder and add an entry to `contentTypes` in `app/scripts/content-types.mjs`. Add it after `course` if it refers to lessons: types are imported in list order.

| Field | What it does |
|---|---|
| `name` | Short name of the type. |
| `folders` | The top-level folders of `app/content/` it claims. |
| `discover(contentDir, { includeDrafts })` | Reads and validates its files and returns its documents. A missing folder is not an error. Throws on anything invalid, naming the file. No database access. Skips drafts unless `includeDrafts`. |
| `importAll(client, docs)` | Writes the documents, after any check that needs the database. All types share one transaction, so do not begin or commit. Returns a summary for the log, such as `12 stories`. |
| `audioStrings(docs)` | The Hungarian strings that need audio, as `{ text, voices }`. `paired` makes the `f` and `m` voices, `single` only the `n` voice, which is never swapped. |
| `hungarianStrings(docs)` | Every Hungarian string as `{ text, file, at, kind }` for `content:qa`; `scripts/content-strings.mjs` helps. Required: `() => []` if there is none. |
| `items(docs)` | Exercises, `example` blocks and `srs` items as `{ file, at, type, payload }` for the structural checks. Required: `() => []` if there is none. |

`content:qa` stops, naming the type, if either of the last two is missing. To write them, make one `collector(file)` per content file and return its `list`. Give each string a place (`at`, such as `frames[i-am].hu`): `c.hu(s, at)` for Hungarian, `c.en(s, at)` for English, `c.text(s, lang, at)` where the file says which, and `c.choices(options, lang, at, right)` for options, `right(i)` telling which are correct. For a payload of one of the [exercise types](#exercises--the-nine-types), `exerciseStrings(c, { type, payload, lang }, at)` does all of it. Pass the kind `'teaching'` for text nobody has to type. An item of `items` with an exercise type gets the answer-key checks. The `drills` type is a short example of both.

In `importAll`, get a clip's address with `requireAudio(manifest, text, voices, context)` from `audio-manifest.mjs`. It fails the import when the manifest lacks the clip. A `single` use of a text that another type made `paired` gets the pair.

For versioned content call `guardVersion(kind, id, version, hash, previous)` before writing, with `hash` from `contentHash(...)` and `previous` as `{ version, hash }` read from the database (or `undefined` for new content). Read YAML with `loadYaml(path)`. All three are exported by `content-types.mjs`.

## Mock exams

`content/exams/<exam>/<slug>.yaml`, where `<exam>` is `cultural`, `citizenship` or `ecl`. The schema is `examSchema` in `scripts/content-schema.mjs`; `exams/ecl/sample-how-it-works.yaml` is a working example. A paper has `id`, `exam`, `level` (required for `ecl`), `title`, `version`, `status`, `sources`, `passRule` and `sections`. The research in `docs/exams/` decides the format and the rules.

- Each section has `id`, `kind`, `title`, `minutes` and `points`. `quiz`, `reading` and `listening` have `parts` of `items`; `points` must equal the items' total. A reading part may have a `text`, a listening part has `audioText` (never shown during the exam), `plays` (default 2) and may have a `text` with its instructions, shown above the recording. With `dialogue: true` it is one recording with two speakers: each line of `audioText` starts with `– `, the woman says the first and the two take turns, 2,000 characters at most. `writing` has `tasks` (below); `speaking` has `stages` (below).
- `npm run exams:level -- <file>` (needs `--with-nlp --with-dictionary`) says how many words of each section are off the word lists of the paper's level, and which forms are above it. Keep the share under 5%. It guesses which word is meant, so it is a measure to read, not a pass. The instructions of a reading task are left out: they end with a line that starts with `Minta:` (example).
- A paper has at most one writing section; it needs an `ecl` paper at A2, B1 or B2 and holds one or two tasks. A task has `id` (not shared with any item), `task` (the kind of text), `prompt` and `points` with `en` and `hu`, `words` (`[min, max]`, at most 200) and a `model` answer of that length, shown with the result. Lengths and times come from `docs/exams/ecl.md`; write our own tasks. The score is the mean of the tasks on the five criteria, as a share of the section's `points`. A learner's text is at most 3,000 characters.
- A speaking stage has a `kind` (`introduction`, never marked; `conversation`; `picture`, the individual talk), `minutes` (they must add up to the section's), `prompts` (the examiner's questions in Hungarian, at most six of 200 characters; the first opens the stage) and `samples` (our own answers, shown to compare with). A `picture` stage has one to four `images` in the story illustration shape (`file`, `alt`, `prompt`, `seed`), each listed in `image-manifest.json`; use zero for the legacy content seed. Make pictures through Codex with `uv run tools/illustrate/make.py <file> --folder exams` (omit the seed from the job file, see `docs/story-authoring.md`). With the AI off the section is self-practice and is not marked.
- An item is `mcq`, `dropdown`, `fill_blank` (with an optional `accept` list of other right answers) or `match` (`left`, `right`, `pairs` as `[left, right]` indexes; extra right items are distractors). It has `points` and an `explanation`, shown only in the results. A match item's points are shared equally between its pairs, so a real ECL matching task of ten is ten items' worth of points. Missing accents score nothing.
  For `fill_blank`, results show only `answer`. List a clock time once because `3.00`, `03.00`, `3:00` and `03:00` all count as the same time.
- A pass rule has `id`, `label` (shown to the learner) and any of `minPoints`, `minEach` (share of the points in every section) and `minAverage`; all that are named must be met. `sections: [ids]` narrows a rule, for the written or oral part. Every rule is judged and shown.

```yaml
# Cultural knowledge exam
passRule:
  - { id: pass, label: "At least 16 of 30 points", minPoints: 16 }
# ECL
passRule:
  - { id: hungary-state, label: "Exam sat in Hungary, state-recognised certificate: at least 40% in each module and 60% on average, all in one session", minEach: 0.4, minAverage: 0.6 }
  - { id: international, label: "Exam sat outside Hungary, or the international certificate: at least 60% in each module", minEach: 0.6 }
```

Never present our cultural exam's question types or points per question as the official format: they are not published.

## Exam topics

Two exams have a study track: the cultural knowledge exam (`content/cultural/`, `/exams/cultural-knowledge`) and the citizenship exam (`content/citizenship/`, `/exams/citizenship`). What differs between them is in `src/lib/exams/tracks.ts`. This section describes the first; for the citizenship exam:

- The nine topics are `CITIZENSHIP_TOPICS` in `scripts/content-schema.mjs`, from the decree ([citizenship.md](exams/citizenship.md)). While none is published, the track's address answers 404 and nothing links to it.
- A topic lists the ids of its stories under `readers`, in reading order, so a story can serve both exams.
- A word that a cultural knowledge topic has too must have the same `en`: they share one review card.
- The mocks are `content/exams/citizenship/mock-<n>.yaml`: 18 questions, two of each topic, 45 points, 27 to pass, 60 minutes. Only the 60 minutes are official, and the pages say so.
- The oral part is practised in the scenarios `citizenship-oral-<nn>`, which the track page lists by that name. Together they ask both questions of all 20 published pairs.

`content/cultural/<topic>.yaml`, one file for each of the exam's six topics, named after its `id` (`symbols`, `history`, `literature-music`, `institutions`, `rights-duties`, `everyday-life`). The schema is `culturalSchema`. The app reads the files when it is built and shows a topic on `/exams/cultural-knowledge/<topic>`, with the stories whose `examTopic` it is.

- `words`: 30 to 50 pairs of `hu` and `en`, from the topic's readers and `docs/exams/cultural-knowledge-exam.md`. The importer makes each one a review card (`vocab:cultural:<hu>`) with this `en` on its back, so a word may be several words long and need not be in the dictionary. No word may be in two topics of one exam.
- `sources`: by a short key, the `title` and `url` of each page or document the questions were checked in. For the official study guide add the page, `#page=12`.
- `questions`: 20, with the ids `<topic>-01` to `<topic>-20`; learners' answers are kept by id, so a replacement asks about the same fact where it can. An item has the shape of a mock exam's (above) and also `sources`, the keys of its own sources, and `payload.translation`, the English of the question and its choices, shown at a tap. Questions 01 to 10 are only in the quiz; 11 to 20 are also in the mocks. In both halves the first five give 2 points and the other five 3.
- The mocks are `content/exams/cultural/mock-<n>.yaml`. Their one section has `fromBank`, a list of question ids, in place of `parts`: two of each topic, 30 points, and no question in two mocks (`src/lib/server/content/cultural-mocks.test.ts`). A question of a mock is part of it: when one changes, raise the `version` of its topic and of that mock.
- In an `explanation` (of a topic question or an exam item), put backticks around quoted Hungarian, inside any quotation marks: ``Vienna is '`Bécs`' in Hungarian.`` The page shows the text without them and a screen reader says that part in Hungarian. Mark words, phrases, titles of works, quoted lines and endings; not names of people and places, and not a title in another language. An unmatched backtick fails the content check.
- Write our own questions from the facts. Never copy or closely rephrase the official samples or the study guide. Ask nothing that changes with an election, and open every source again before a fact changes. A question whose fact no source confirms is replaced.

## Writing tasks

`content/writing/prompts.yaml` holds the tasks of `/write` (`writingSchema` in `scripts/content-schema.mjs`). Each has `id`, `level`, `kind` (`free` or `exam`), `task`, `prompt` and `points` in English and Hungarian, `minWords`, `maxWords` and a `model` answer of that length. Exam-style tasks follow the shape in `docs/exams/ecl.md`; write our own, never copy an ECL paper. Nothing is imported: the app reads the file when it is built. While the file is `status: draft` the tasks exist only where `IMPORT_DRAFTS` is set. Never rename an id: learners' texts are stored under it. For `content:qa`, the Hungarian is `prompt.hu`, `points[].hu` and `model` at every level, and `prompt.en` and `points[].en` are English; a task has no items to check for structure.

## Conversation scenarios

`content/scenarios/<id>.yaml`, one role-play per file, shown at `/speak`. The schema is `scenarioSchema` in `scripts/content-schema.mjs`. The model plays `aiRole` and never gets more than what is in this file and the conversation itself. The content process is the same as for lessons: `draft` until a second model has checked every Hungarian string, translation and goal. Bump `version` on any change. No audio is generated: lines are spoken by ElevenLabs when a learner asks to hear one ([Spoken replies](ai-routing.md#spoken-replies)).

```yaml
id: a1-coffee               # the file's name; stored with learners' conversations, never rename
title: Ordering a coffee
level: A1                   # the model is told to stay at or below it
register: formal            # formal (ön) or informal (te)
setting: A small café in Budapest, at the counter.    # one sentence, English
aiRole: the person serving at the café
learnerRole: a customer
goals:                      # 2 to 4 things the learner must get done, each checkable
  - order a drink
  - ask how much it costs
  - thank them and say goodbye
opening: { hu: "Jó napot kívánok! Mit kér?", en: "Good day! What would you like?" }   # the AI's first line
phrases:                    # up to 15, shown under "Hints"
  - { hu: "Kérek egy kávét.", en: "I'd like a coffee, please." }
  - { hu: "Mennyibe kerül?", en: "How much is it?" }
maxTurns: 12                # learner lines, 2 to 20 (default 12)
version: 1
status: draft               # draft → reviewed
sources: ["..."]
provenance: { authoredBy: "...", validatedBy: "...", validatedOn: "2026-12-28" }
```

Hungarian: `opening.hu` (the partner's first line) and `phrases[].hu` (the hints). English: `title`, `setting`, `aiRole`, `learnerRole`, `goals` and every `en`. Every goal should be reachable with the phrases. Write a goal as something the learner says or asks ("ask what you should do", not "find out" or "agree"), so that two readers of the transcript would agree whether it was met. While the AI is off, learners have only the opening and the phrases, so together these must be enough to act the scene out. If a goal is to respond to an argument, let the opening contain one. The conversation never asks for a real name or address: say in `learnerRole` or the goal that it can be invented. The length limits of the schema keep the AI prompt bounded: change them together with `MAX_PROMPT_BYTES` in `src/lib/server/ai/conversation.ts`.

## Drills

A drill is a list of checked sentences with a slot, and the words that make sense in it. `/practice` lists the drills, and `/practice/<drill id>` asks ten items at a time (a drill of sound pairs twenty). Each file in `content/drills/` is one drill. Adding the file is all it takes: the hub, the "Suggested for you" list, the Today card and the sitemap find it by themselves.

A complete drill, with a frame of each of the kinds that have a slot (see also [Listening](#listening-asking-by-ear), [Sound pairs](#sound-pairs-which-of-two-words) and [Word order](#word-order-tiles-to-arrange)) (`drills/inessive.yaml` is a real one):

```yaml
id: drill-place-example     # kebab-case; NEVER change it or a frame's id: answers are stored under them
title: "Where are you?"     # shown on the hub
skill: inessive-superessive # one id from skills.yaml; every answer moves the learner's score for it
level: A2                   # the hub groups by it
version: 1                  # bump when a frame changes
status: draft               # draft drills never reach production; the ladder is the same as for lessons
srs: ["grammar:vowel-harmony-ban-ben"]   # optional: review cards of lessons that every answer reviews
sources: ["Rounds, Carol: Hungarian — An Essential Grammar (Routledge, 2nd ed.), chapter “The case system”"]
frames:
  - id: i-am
    ask: form               # the learner types the word with the right ending
    hu: "A(z) ___ vagyok."  # exactly one ___; a(z) becomes a or az to suit the word
    en: "I am in the ___."  # exactly one ___, filled with the filler's English
    pos: noun               # the part of speech the slot needs
    tags: [inessive, sg]    # the form the slot needs
    fillers: { bolt: shop, étterem: restaurant }   # dictionary word: its English in this sentence
  - id: inside-or-on
    ask: choice             # the learner picks one of the options
    hu: "A kulcs ___ van."
    en: "The key is in the bag."                   # the whole sentence, no slot
    options: ["a táskában", "a táskán"]            # what can fill the slot; the order on the page is random
    answer: "a táskában"                           # one of the options, letter for letter
    why: "Inside something: -ban or -ben."         # optional on every frame: one line, shown after the answer
```

What the learner sees: `Az ___ (étterem) vagyok.`, "I am in the restaurant.", and the answer is `étteremben` (in the restaurant).

A slot written straight after a word (`A ház___ van.`) takes endings. Write them as usual, `-ban`: the button shows the hyphen and the finished sentence drops it (`házban`). A slot written straight before a word (`Anna ___megy a boltba.`) takes prefixes in the same way: `be-` gives `bemegy` (goes in). `—` as an option there means no ending, or no prefix. Where the slot touches no word (`Nem megy ___.`) write `be`: the import refuses an option whose hyphen would stay in the sentence, and two options that give the same sentence (`be` and `be-`). The answer is part of an item's `ref`, but without the hyphen, so adding or removing it keeps recorded answers.

**One item is one frame with one filler.** An `ask: form` frame gives an item for each filler, and an `ask: choice` or `ask: order` frame gives one. An unknown field stops the import.

### Listening: asking by ear

An `ask: listen` frame speaks a text. The learner types it, or picks what it means. Each entry of `items` is one item, with a clip of its own. A worked example:

```yaml
frames:
  - id: prices
    ask: listen
    of: price          # optional: number | price | time | date. What was heard is then judged as a quantity, see below
    write: true        # optional, needs `of`: also ask it the other way round, showing `en` and asking for `hu`
    items:
      - { hu: "ezerötszáz forint", en: "1500 Ft", value: "1500" }
  - id: times
    ask: listen
    of: time
    items:
      - { hu: "fél nyolc", en: "7:30", value: "7:30", voice: m }   # voice: n (default) or m
  - id: dates
    ask: listen
    of: date           # a date is always picked, never typed
    items:
      - { hu: "március tizenötödike", en: "15 March", value: "03-15",
          options: ["15 March", "13 March", "15 May", "30 March"], answer: "15 March" }
```

- `hu` is what is said, and the sentence shown after the answer. `en` is shown with it, and is the question of `write`.
- Without `of` and `options`, the learner types the Hungarian they heard, checked like any other typed answer (accent-aware).
- `value` is digits: a number or price as `1500`, a time as `7:30` on the 12-hour clock, a date as `03-15`; the import checks it against `of`, and refuses two items with one value. It ends the item's ref (`drill:<drill>:<frame>:<value>`, and `…:write-<value>`), so never change one that has been released.
- Clips: every `hu` gets one, from the voice of its item, so that a drill mixes two speakers. `audio:generate` makes them, `audio:qa` checks them, and the import fails on a missing one. An item stored without a clip is never asked.
- One or two words are judged by `audio:qa` on length and pauses only. For numbers, also read what the transcriber hears: it catches a garbled take that those checks pass.

**What counts as the same answer** for `of` (`classifyQuantity` in `src/lib/engine/numbers-hu.ts`, with its tests). A correct answer is never marked wrong for the way it is written:

- **numbers and prices:** `1500`, `1 500`, `1.500`, `1,500`, `12 ezer`; for a price also with `Ft`, `HUF`, `forint`, `,-` or `,00`;
- **times:** `7:30`, `19:30`, `7.30`, `7h30`, `730`, `7 30`, `7 óra 30 perc`, `fél 8`; for a full hour `8` or `8 óra`; for twelve also `dél` and `éjfél`. A clip says neither morning nor evening, so both are right;
- **words, always accepted:** what was said, with or without spaces and hyphens, `egyezer` for `ezer`, a price with or without `forint`, a time also in its `óra … perc` wording. For a time with ten or more minutes, the two numbers alone also count, as in `nyolc ötvenöt` (8:55).
- **`két` and `kettő`:** in a listening question either will do, anywhere. In a `write` question `két` is right only before a noun (`két forint`, where `kettő` may stand too); alone it is `kettő`;
- words without their accents, or with a wrong one, are "check your accents", as everywhere;
- in a `write` item the digits are the question, so only words count.

A date item has `options`; there is no typed date. If a clip will not play, the round offers to skip the item, and records nothing.

The number, price, time and date drills (`drills/{numbers,big-numbers,prices,times,dates}.yaml`) are written by `node scripts/gen-quantity-drills.mjs` from `numbers-hu.ts`. Change the script, not the files.

### Sound pairs: which of two words

An `ask: hear` frame plays one word of a pair and asks which it was. An `ask: same` frame plays two clips and asks whether they were the same word. `drills/sounds-gy-ty-ny.yaml` is a real one.

```yaml
frames:
  - id: which
    ask: hear
    why: "gy, ty and ny are single sounds."
    pairs: &pairs          # the two frames share one list
      - [{ hu: agy, en: brain }, { hu: ágy, en: bed }]
  - id: same
    ask: same
    why: "gy, ty and ny are single sounds."
    pairs: *pairs
```

- The two words of a pair must differ in **exactly one sound**, which the schema checks (`oneSoundApart` in `drill-frames.mjs`: a doubled letter, or a letter such as `sz`, is one sound). Each must be a dictionary word or a certain form of one, and none may be in `wordlists/excluded.tsv`.
- Every word gets a clip in six voices: `f`, `m`, `f2`, `m2`, `f3` and `m3`, all ElevenLabs. `n` is left out, because it is the speaker of `f`. `audio:generate` makes them all. There are six and not more because no other Hungarian library voice we tried (seven, on 28 December 2026) kept the long word of a pair longer than the short one with steady clip lengths. Try a new voice on contrast words such as `kor` (age) and `kór` (disease) before buying every word in it; a request with a library voice adds it to the ElevenLabs account.
- Where a pair differs in length and the clip of the long word is not longer than that of the short one, the clip that is out of line has the verdict `listen` in the manifest, never `pass`. The length of a whole clip is only a rough sign: a listener decides.
- `npm run audio:commons -- --bundle <name>` adds the Wikimedia Commons recording of a word where the dictionary links one, as the voice `commons`, with its author, licence and address. It needs `COMMONS_USER_AGENT`, a client name with a contact address: Wikimedia refuses a client without one.
- **Only clips a native speaker has confirmed are ever played.** A word is used once three of its voices are confirmed (`MIN_VOICES` in `items.ts`), and a pair once both its words are. A round always has 20 questions: with few pairs open they come round again, in other voices, but only after every question has been asked. An answer still counts if a clip loses its confirmation while the learner is in the round. Until a drill has a pair, the hub and its page say “Being checked by native speakers”. See [Native review](#native-review).
- In a `same` item the two clips are always of two different voices, so that the voice does not give the answer away.
- **"Say it".** After an `ask: hear` question the learner can say the word, if the pronunciation service is on and judges the sound in which the pair differs (a setting of `services/pron`; for single words `e`/`é` and `s`/`sz` unless changed). It uses the pair's confirmed clips and needs nothing in the file. It is a hint: nothing is marked or stored.
- The refs are `drill:<drill>:<frame>:<word>-<word>-<played word>` and `…-same` or `…-different`.

### Word order: tiles to arrange

An `ask: order` frame shows the English and the words as tiles, and the learner puts them in order. One frame is one item.

```yaml
frames:
  - id: nem-megir
    ask: order
    en: "I haven't written it."   # what the learner sees; capitals can mark the emphasis: "ANNA wrote it."
    words: [nem, írtam, meg]      # the tiles, in the right order; the page mixes them
    answer: "Nem írtam meg."      # the sentence as it is written, and the only order that counts as right
    why: "Negation: after nem the prefix follows the verb."   # required here
```

- The import checks that `words`, joined with spaces, are the `answer` without its first capital and its closing `.`, `?` or `!`. A tile with a closing mark is refused, because it would show the last place. A comma inside the sentence stays on its tile (`"megírtam,"`).
- Write the first tile in lower case. **Only a name has a capital**, as anything else would show the first place. `content:qa` warns about every first tile with a capital: check that it is a name.
- **There must be only one right order for that meaning and emphasis**, and the sentence itself must see to it: there is no field for a hint or a second answer. Hungarian lets most nouns, names and time words move to the front as the topic, or behind the verb: beside `Nem írtam meg az e-mailt` (I haven't written the email), `Az e-mailt nem írtam meg` is right too. So write short sentences in which the only free choice is the one being drilled: the verb and its prefix, `nem` or a helper verb, and at most one other part. Leave out the subject and any second noun phrase or adverb, and keep words that belong together on one tile. Ask the reviewing model about every item: "Is any other order also correct for this exact meaning and emphasis?" If the answer is yes, rewrite or drop the item.
- The ref is `drill:<drill>:<frame>:order`. It does not contain the sentence, so a spelling can be corrected after the release. For a different sentence, use a new frame id: the old one's recorded answers were about the old sentence.

### The form comes from the dictionary

You never write the inflected form. `pos` is the part of speech, as the dictionary writes it: `noun`, `verb`, `adj`, `num`, `pron`, `name`, `det`, `adv` or `postp`. `tags` are the canonical tags of [tags.md](word-engine/tags.md), and must be **all** the tags of the form: `pos: noun` with `[inessive, sg]`, or `pos: verb` with `[1sg, indefinite, present]` for `olvasok` (I read). To see a word's parts of speech and tags:

```bash
docker exec pg-dev psql -U hungarian -d "$LH_DB" -c \
  "select e.pos, f.form, f.tags, f.uncertain from dict_forms f join dict_entries e on e.id = f.entry_id where e.lemma = 'bolt'"
```

**The rule:** only the filler's entries with the frame's `pos` count. Among their forms with exactly the frame's tags, leaving out any flagged `uncertain`, there must be exactly one spelling. The import refuses everything else, and names the filler:

- **not that part of speech:** `olvas` (to read) in a `pos: noun` frame;
- **no such form**, or only an `uncertain` one;
- **two spellings:** `hotel` (hotel) has `hotelben` and `hotelban`, both right, so one of them would be marked wrong. Choose another word, or read on.

**When nearly every word has two forms**, write `several: true` in the frame. It is there for the informal imperative: `várj` and `várjál` (wait!) are both right. Each certain form with the frame's tags is then accepted, the shortest is the one shown in the sentence, and the others follow as "Also right". Look up every filler first (the query above), because only the most common of the words spelled alike counts: for `szél` that is wind (`szelek`), not edge (`szélek`), whatever the English of the filler says. A frame without `several` refuses such a word. A rare form (`idője` beside `ideje`, his or her time) is accepted as an answer in every frame, but never shown. Do not use `several` to let a doubtful filler through.

Another part of speech does no harm: `vár` is a noun (castle) and a verb (to wait), and `pos` says which one the frame asks for. A spelling with one more tag, such as the `archaic` past `ada` beside `adott` (gave), is a different form and does not count either. `certainForm` in `app/scripts/drill-frames.mjs` is the rule, for the import and for every round.

`npm run dict:import` must therefore have run first; `scripts/dev-setup.sh` does both. Its sample has only 2,000 words. With the sample, a filler that is missing is a warning, and the app leaves it out of the rounds. **Before you open a pull request, check against the full dictionary:** `scripts/dev-setup.sh --with-dictionary`. There, and in production, a missing word is an error. With an empty dictionary nothing is checked, and a warning says so.

The app looks the form up again for each round. If a later dictionary import breaks the rule for a filler, it is not asked.

### What `content:qa` checks in a drill

Hungarian: each frame's `hu`, each filler word, a choice frame's finished sentence and options (not endings or prefixes: `-ban`, `be-`), and an order frame's `answer`. English: `title`, `en`, `why` and the filler meanings. It needs no `lang` marks. It does not put the fillers into a form frame: the inflected forms need the dictionary, and the import already requires one certain form for each filler. So a finished form sentence is never checked as a whole (for example a plural after a numeral); read them in the round.

### Choosing sentences and fillers

- The finished sentence must be natural with **every** filler, and the form must be the only right one for the English. `étlap` (menu) takes `étlapon` (on the menu), so it is no filler for an "in" frame. This is the most common mistake: ask the reviewing model to check each frame with each filler.
- Before the slot write `a(z)`, never `a` or `az`: `A iskolában` is wrong. The import refuses an article that does not fit. In an `ask: choice` frame, put the article in the options if it would give the answer away.
- Take fillers from the lessons' `vocab:` items of that level or below. Never pick them by frequency rank: the ranks come from film subtitles.
- The English of a filler is written by hand because the dictionary cannot say which meaning is meant. The first meaning it gives for `újság` (newspaper) is "newness".
- The validation gate below applies: `draft`, then a review by a second model, then `reviewed` with `provenance`.

### How an answer is recorded

The round page posts it to `/api/attempts`, the address the lessons use, with `ref` in place of `exerciseId`:

```ts
sendAnswer('/api/attempts', { ref: 'drill:drill-inessive:i-am:bolt', result, ...event }); // event from newAnswerEvent(user.id)
```

`eventId` and `accountId`, which `newAnswerEvent` makes, are required: without them the answer is refused (400). An answer from another account is refused too (409).

A story's dictation posts there too, one sentence at a time, with `ref: 'story:<story id>:<sentence id>'`. The answer is only stored in `attempt_log`, with source `story`: no lesson progress, score or review card changes.

`ref` is `drill:<drill id>:<frame id>:<filler>`, where the filler of a choice is its answer without the hyphen of an ending or prefix (a hyphen alone stays), and that of an order frame is the word `order`. `recordDrillAnswer` in `app/src/lib/server/drills/record.ts` refuses a `ref` that no drill has (404); a sound pair counts even when its clips may not be played now. In one transaction it then stores the event in `attempt_log` (source `drill`), updates the score of the drill's `skill`, and reviews its `srs` cards. The same event sent twice counts once. Only the first answer to an item is sent, and a visitor's answers are neither sent nor kept. `buildRound` in `round.ts` prefers the items whose latest answer in the last 30 days was wrong.

### Removing a drill

Delete the file, or set it back to `status: draft`. The next import retires the drill: it leaves the hub, the suggestions, the Today card and the sitemap, its page is a 404, and answers to it are refused. Its rows stay in the database, because learners' answers point at them. A file with the same id brings it back.

### What the format cannot express yet

A package that needs one of these adds it as a [kind of frame](#adding-a-kind-of-frame), with its own `ask`. Do not work around the format or build a second practice page.

- **Two slots in one sentence** (`Budapest___ Szeged___`, from Budapest to Szeged). `fillSlot` and the schema want exactly one `___`. Until then, ask for the two together with `ask: choice`, or write two frames. To add it: a variant with a list of slots, each with its own `pos` and `tags`, and an item of type `dialogue` (one gap per slot, each on a line of its own unless the package changes that). An item's ref has room for one filler, so a frame needs a fixed pair of words, or pairs with a name.

### Adding a kind of frame

A new `ask` needs no table, page or endpoint, only:

1. a variant in `drillFrameSchema` (`app/scripts/content-schema.mjs`), and in `drillSchema` any rule about the whole frame;
2. an entry in `ITEMS` (`app/src/lib/server/drills/items.ts`), which turns a frame into items. An item names one of the [exercise types](#exercises--the-nine-types) and its payload, and `ExerciseHost` shows it. `ask: form` is a `fill_blank`, `ask: choice` an `mcq` and `ask: order` a `sentence_build`. The type also decides whether the `srs` cards count as recognition or production;
3. if it has audio: its strings in the `audioStrings` of `drills` (`app/scripts/content-types.mjs`), and the clip addresses added in `importAll`;
4. a test of each, and a line here.

To put a round on another page, load `buildRound(drillId, userId, size)` on the server and pass the items to `DrillRound` (`#lib/drills/DrillRound.svelte`), as `routes/practice/[drillId]` does.

## Grammar guide pages

`content/grammar/<id>.yaml` makes the page `/grammar/<id>`: one grammar point, explained, with a table, examples with audio and a round of five sentences from a drill. The schema is `grammarSchema` in `scripts/content-schema.mjs`; unknown fields are refused. The area is behind the `grammar` switch in `PUBLIC_FEATURES`. A published page is public, in the sitemap and indexed; a `draft` is never imported in production.

### Fields

| Field | What it is |
|---|---|
| `id` | kebab-case, and the file name without `.yaml`. It is the page's address: **never change it once published**, or the address dies. |
| `title` | The `h1`, the list entry and the search text. English, with the endings named: `In something: -ban and -ben`. |
| `summary` | One sentence, at most 160 characters. It is shown under the title and is the page's description for search engines. |
| `level` | `A1` to `C2`. The index is grouped by it. |
| `skill` | A tag from `content/skills.yaml`. |
| `version` | Raise it whenever `title`, `summary`, `level` or `blocks` change. |
| `status` | `draft`, `reviewed` or `community_verified`, as for lessons ([review gate](#the-moe-validation-gate-mandatory-before-status-reviewed)). |
| `sources`, `provenance` | As for lessons. |
| `retired`, `redirect` | See [Taking a page down](#taking-a-page-down). |
| `drill` | **Required.** The `id` of a [drill](#drills) that practises the point. It must be published, so a reviewed page needs a reviewed drill: write the drill first. |
| `lessons` | Ids of the lessons that teach the point. The page lists them under "Taught in", and each of those lessons links back under "Grammar". The link is set here only; do not edit the lesson. |
| `related` | Ids of other grammar pages, listed under "Related". The link is one way: name it on both pages if it should go both ways. |
| `blocks` | What the page says, in order: the four block types of lessons. |

A missing drill, lesson or related page stops the import, which in production stops the container: check with `npm run content:import` before you push. A page that is not a `draft` may name only published drills, lessons and pages, also on your machine where drafts are imported.

### Taking a page down

A published address never just disappears: the import refuses to run if a published page's file is deleted, renamed or set back to `draft`. Keep the file and add `retired: true`. The address then answers 410 (gone), or with `redirect: <id>` sends visitors to that published page. A retired page is in no list and not in the sitemap. To rename a page, copy it to the new file and id, and retire the old one with `redirect`. The import can only see this against a database that already has the page, so your own fresh database will not warn you.

### Blocks

`prose` (`text`) and `callout` (`text`) are **English**, plain text without markup. A Hungarian word in them is only checked if it has an accented letter, so keep Hungarian sentences in examples and tables. `example` (`hungarian`, `english`) always has audio.

`table` has `lang` (`hu` or `en`, one per column) beside its `payload`, and in the payload `headers`, `rows` and optionally `audioColumns` (numbers of `hu` columns, from 0). Every `hu` cell is marked as Hungarian on the page, so that screen readers pronounce it; never put Hungarian in an `en` column. A table too wide for the screen is shown as cards, one per row, with the column headers as labels (`src/lib/content/table-width.ts`): keep headers short, and put the word and its meaning first. Every table with a `hu` column says how its Hungarian is checked, with one of:

- **`forms` (use this for every paradigm).** `lemma` is the column with the dictionary word, `pos` its part of speech, and `columns` gives each other `hu` column its grammar tags (the tags of [drills](#the-form-comes-from-the-dictionary)). The import compares every cell with the dictionary and refuses the file when a cell differs, the dictionary has two such forms, or only a doubtful one. Type the form; the import proves it. Every `hu` column must be the lemma or be listed. A cell is the bare form, without article or punctuation.
- **`handTyped`, the exception**, only for what the dictionary cannot check: endings on their own (`-ban`) and phrases. It needs `why` (a sentence) and `reviewedBy` (who checked these cells):

  ```yaml
  handTyped: { why: "phrases with an article, which forms cannot hold", reviewedBy: "codex (OpenAI)" }
  ```

  The import refuses it when a one-word `hu` cell is a word or certain form the dictionary has: use `forms` then. What remains goes through the content checks' spelling like any Hungarian.

The import compares with whatever dictionary the database has, which may be the 2,000-word sample or nothing. So a page that is not a `draft` also needs a [recorded pass](#the-recorded-dictionary-check) against the full dictionary.

Examples are typed by hand too, and are checked the same way: spelling, words and the model review. Reuse reviewed sentences from lessons where you can: they need no new review and their audio exists. New audio is made as in [Audio](#audio) (`npm run audio:generate -- --bundle <name>`, then `audio:qa` and `audio:push`); the import fails without it.

### The recorded dictionary check

A `reviewed` (or `community_verified`) page is imported only with its pass: the file `content/grammar/<id>.pass`, beside the page. A `draft` page and a `retired` one need none. From `app/`:

```bash
../scripts/dev-setup.sh --with-dictionary   # the full dictionary, at the importer's current revision
source ../scripts/dev-env.sh                # DATABASE_URL of your own database
npm run grammar:check -- content/grammar/<id>.yaml    # without a file: every page, drafts included
```

It needs no language service and nothing imported from your page (not its drill, lessons or audio). It compares every `forms` cell with the dictionary and checks the `handTyped` tables as above. For a page that passes it writes `<id>.pass` (one line, a hash) and prints `<id>: passed`; for one that fails it deletes the pass, prints `<id>: FAILED` with the reasons, and exits 1. Commit the `.pass` with the page. Never write or edit one by hand.

The pass covers the page's tables (`lang`, `rows`, `forms`, `handTyped`) and the revision of the dictionary importer (`IMPORTER` in `scripts/dict/import-kaikki.mjs`). Run the check again after changing a table, or when that number is raised. Changes to prose, examples or other fields keep the pass. `scripts/verify.sh` catches a forgotten check without the dictionary: its unit tests fail on a page whose pass is missing or out of date.

A pass shows that nothing changed since it was written, not that the dictionary is right about Hungarian: the [review gate](#the-moe-validation-gate-mandatory-before-status-reviewed) is still needed.

#### What a refusal means

| Message | What to do |
|---|---|
| `status reviewed, but it has no recorded pass` | Run `grammar:check` for the page and commit the `.pass`. |
| `... the page's tables or the dictionary importer's revision have changed since it passed` | The same: check again and commit. |
| `DATABASE_URL is not set` | `source ../scripts/dev-env.sh`. |
| `the database has N dictionary words, not the full dictionary` | `../scripts/dev-setup.sh --with-dictionary`, then check again. |
| `the dictionary is at revision "...", but this code imports revision vN` | The same command imports the dictionary again. |
| `...: not a grammar page in ...` | Give the path of a `.yaml` file in `content/grammar/`, relative to `app/`. |
| `the table says "X", the dictionary "Y"` | The cell is wrong, or `columns` names the wrong tags. Fix whichever it is. |
| `"word" is not in the dictionary` | Check the lemma's spelling (the dictionary form, such as `ház`). If the dictionary really lacks it, use another word. |
| `"word" is not a noun in the dictionary` | `forms.pos` does not fit the word. |
| `"word" has no such form` | The tags in `columns` do not exist for this word: compare them with [the drill tags](#the-form-comes-from-the-dictionary). |
| `"word" has 2 such forms (a, b)` or `has only a doubtful form` | The dictionary cannot say which spelling is right. Use another word in the table. |
| `handTyped is refused, as the dictionary can check "..."` | Move those words into a table with `forms`. |
| `a forms cell is one bare form: no punctuation` | Remove articles, full stops and brackets from the cell; use an example for a sentence. |
| Lines like `blocks.2.payload...: ...` | The file does not fit the schema: fix the named field. |

When the running site starts (`docker-entrypoint.sh` sets `KEEP_REFUSED_CONTENT`), a page that any of these checks refuses does not stop it: the log says `WARN /grammar/<id> was NOT imported`, the page stays as it was last imported (a new page stays away), and the rest of the content is imported.

### Links to words

A page has no field for words. The words of a `forms` table are its `lemma` column, stored with the page, which is where word pages can link from and to once the dictionary area exists. Do not write addresses in the text.

### What a page cannot express yet

- A highlighted ending, or any other markup, inside an example, a paragraph or a cell.
- Headings, lists, or a language mark on a Hungarian word inside `prose` or `callout`.

### House style

- At most 250 words of explanation (`prose` and `callout` together).
- Lead with what it means in English, then the shape.
- One table. Two are accepted by the import but are against the style: usually it is two pages.
- Three to six examples.
- One callout, for the single trap.
- Cite a section number only if you have checked it in the book.
- The commonest fault is a rule stated too broadly ([pilot report](grammar-pilot-report.md)). Write "usually" where a common word breaks the rule, and name one such word if there is room.
- Say what decides in terms of the Hungarian form ("the object has `a` or `az`"), not of what the speaker means.
- Say which "you" is meant: `te`, `ti` or the polite `Ön`. This goes for drill frames too: put `te` or `ti` in the sentence, or "(plural)" in the English.

### A complete example

This is `content/grammar/inessive.yaml`, as published:

```yaml
# A grammar guide page: docs/content-authoring.md, "Grammar guide pages".
id: inessive
title: "In something: -ban and -ben"
summary: "To say that something is inside something else, Hungarian usually adds -ban or -ben to the noun instead of using a word for in."
level: A2
skill: inessive-superessive
version: 1
status: reviewed
sources:
  - "Rounds, Carol: Hungarian — An Essential Grammar (Routledge, 2nd ed.), chapter “The case system”"
provenance:
  authoredBy: "claude-sonnet-5-6"
  validatedBy: "codex (OpenAI)"
  validatedOn: "2026-12-28"
  moeVerdict: "pass-with-fixes"
lessons: [a2-location-cases]
related: []
drill: drill-inessive
blocks:
  - type: prose
    payload:
      text: >-
        Where English puts "in" before a noun, Hungarian usually puts an ending on it. The ending
        answers the question "where?": inside what place or thing somebody or something is. Some place
        names take another ending instead, as in Budapesten (in Budapest).
  - type: prose
    payload:
      text: >-
        There are two shapes, and vowel harmony picks one. A noun with only back vowels takes -ban,
        and a noun with only front vowels usually takes -ben. A noun with back vowels and only i or é besides them
        also usually takes -ban. A final -a or -e becomes long before the ending.
  - type: table
    lang: [hu, en, hu]
    payload:
      headers: ["Word", "Meaning", "With -ban or -ben"]
      forms:
        lemma: 0
        pos: noun
        columns: { "2": [inessive, sg] }
      audioColumns: [2]
      rows:
        - ["ház", "house", "házban"]
        - ["bolt", "shop", "boltban"]
        - ["szoba", "room", "szobában"]
        - ["kert", "garden", "kertben"]
        - ["étterem", "restaurant", "étteremben"]
  - type: example
    payload:
      hungarian: "A kulcs a táskámban van."
      english: "The key is in my bag."
  - type: example
    payload:
      hungarian: "Könyvelő vagyok, egy irodában dolgozom."
      english: "I am an accountant; I work in an office."
  - type: example
    payload:
      hungarian: "Szerintem a városban jobb élni, mert minden közel van."
      english: "I think it is better to live in the city, because everything is close."
  - type: callout
    payload:
      text: >-
        Do not mix up where something is with where it is going. -ban and -ben mean in. Into is another
        pair of endings, -ba and -be, without the n.
```

## Word times for read-along

The story reader outlines the word being said, in the clips whose words have been timed. The others highlight their sentence only.

The whole library was timed on 2026-12-29. After buying new clips, time them with the two commands below, using `--all` for every clip that has no times yet (dry run first).

```bash
cd app
npm run audio:timings -- --story <id> --dry-run       # or <id>:<sentence id>, or --all
ELEVENLABS_API_KEY="$(pass show elevenlabs/claude-code-api-key | head -n 1)" npm run audio:timings -- --story <id>
```

- Times come from ElevenLabs forced alignment of the finished clip (billed by its length, about 21.7 credits a minute), so they fit the 300 ms of silence at its start. Run it after `audio:qa`, when the take is final.
- They are kept in `app/audio-timings/<bundle>.json` and **committed to git**. `audio:push`, `audio:pull` and the manifest are unaffected.
- Each entry names the checksum of the clip it was made from. A clip bought again loses its highlighting until it is timed again; `audio:verify` lists such entries.
- The server sends a clip's times only when the checksum they were made from equals the one in `audio-manifest.json`, without reading any clip: the clips may live on another host (`PUBLIC_AUDIO_BASE_URL`). That a browser or saved page never plays an older take under the same name relies on every clip's address changing with its bytes (package X05).
- A clip with times that make no sense (not finite, negative, starts not strictly rising, an end before its start or after the next start, not one start and end for each word) plays with its sentence highlighted only; the content import and `audio:verify` name such records, and running `audio:timings` again times the clip afresh.
- A timing file that does not parse costs its own clips their highlighting and no story fails for it, but `audio:timings` stops on it: restore it from git (`audio:verify` names the file).
- A clip whose words cannot be found in the alignment (mostly digits) is left without times.
- The text-to-speech "with timestamps" endpoint is not used: on ten sentences it counted the pause before a word as part of it, up to 0.5 s early (issue 196).

## Citing sources

Cite the book and, only where its published table of contents confirms it, a chapter by its title; `content:qa` refuses a section, page, chapter or unit number that is not listed, with where it was seen, in `app/content/verified-citations.txt`.

## Skill tags

`app/content/skills.yaml` lists what exercises train: `id`, `name`, `level` and the `lesson` that teaches it. A lesson sets `defaultSkills: [tag]` for all its exercises, and an exercise that trains something else replaces that with `skills: [tag, ...]`. Checkpoint exercises each set `skills`. Every skill has to be trained by a published exercise or drill. An unknown tag stops the import, and the database tests fail if a published exercise has none. Tags are not learner-visible, so changing them needs no `version` bump. Never rename an id: learners' scores are stored under it.

## Content checks (`content:qa`)

`npm run content:qa` (from `app/`, after `source ../scripts/dev-env.sh`) checks the Hungarian content, drafts and the placement test included, and writes `content-qa-report.md`, grouped by file.

| Exit | Meaning |
|---|---|
| 0 | everything checked, no error |
| 1 | an error (with `-- --strict`, or a warning) |
| 2 | no error, but not everything was checked: the `PARTIAL` lines say what |

`scripts/verify.sh` always runs it and shows exit 2 as `PARTIAL`, which does not fail the run.

| Check | Level | Needs | What |
|---|---|---|---|
| answer-key | error | files only | `sentence_build` tiles that cannot be joined to the answer, `correctIndex` not a whole number of an option, two options that read the same, `correct` not among the options, a `fill_blank` prompt without exactly one `___` |
| answer-key | warning | files only | a comma in a `fill_blank` or `transform` answer (a learner who leaves it out is still right); a capital on the first tile of an `ask: order` drill frame, which only a name has |
| consistency | error | files only | one `srsItems` id with different payloads |
| translation | warning | files only | an `example` block without English |
| allowlist | error | files only | an entry without a reason |
| citation | error | files only | a number in `sources` that is not on the verified list ([Citing sources](#citing-sources)), or a line of that list without where it was seen |
| spelling | error | language service (`scripts/dev-setup.sh --with-nlp`) | a word hunspell does not know |
| recognition | warning | database with a dictionary | a word the dictionary lacks, also under the service's lemma. A note to look at, not proof of a mistake |
| numeral | warning | database with a dictionary | a plural noun after a numeral |

**What the sample dictionary is enough for.** The committed 2,000-word sample (what `dev-setup.sh` imports) runs `recognition` and `numeral`, but the run counts as partial: a plural is only seen for a word in the sample, and most of its recognition warnings are the sample's gaps. A complete run needs `scripts/dev-setup.sh --with-dictionary` and `--with-nlp`. With an empty dictionary neither check runs.

**Which language a field is in** is never guessed. `lang` beside the field says it: `hu` (checked whole), `en` (only words with an accented letter are checked, so a Hungarian word there that lost all its accents is missed) or `quoted` (English whose `'…'` quotations are all Hungarian).

```yaml
- id: ex1
  type: mcq
  lang: { prompt: quoted, options: en }   # required on every mcq
  payload: …
- type: table
  lang: [hu, en]                          # required on every table, one per column
  payload: …
```

Also required: `left` and `right` on a `match` item, `prompt` (and `points`) on a writing task or speaking stage. Elsewhere the default is `hu` for prompts, sentences, answers and dropdown options, and `en` for translations, hints, instructions, explanations, card backs and meaning options; override with `lang: { prompt: en }` (a `grammar:` item: `lang: { back: en }`). Marks are not content: no `version` bump.

**Allowlists.** One `word # why` per line; a line without a reason is an error. `app/content/qa-names.txt` holds names and loanwords, accepted anywhere; a capitalised name is also accepted with a case ending (`Davidnek`, `Sammel`), so list the bare name once. `app/content/qa-wrong-options.txt` holds deliberate mistakes, accepted only in an incorrect option. In either, `word @ content/<file> [place] # why` allows a word only there. Never allowlist a real mistake; fix it (and bump `version`).

**Word lists.** The theme, `excluded` and `kept` lists are spell-checked. `levels.tsv` is generated from the dictionary and is not.

**As a library.** `app/scripts/qa-checks.mjs` exports each check with typed findings; generators pass their own strings and items.

## Module file (`_module.yaml`)

```yaml
id: a1-foundation        # kebab-case, globally unique, NEVER change (stable ID)
tier: A1                 # must match the directory
title: Foundation
description: One sentence shown on the curriculum page.
position: 0              # order within the tier
```

## Lesson file — the full shape

```yaml
id: a1-greetings         # stable ID — progress/SRS reference it; never rename
title: "Greetings & polite phrases"
version: 1               # bump on ANY content change (drift guard enforces this)
position: 0              # order within the module
status: draft            # draft → reviewed (after MoE) → community_verified
objectives:              # each objective should map to ≥1 exercise
  - Greet people formally and informally
skills: [reading, listening, speaking]   # which of the 4 skills it trains
minutes: 20
prerequisites: [a1-alphabet]             # lesson ids that unlock this one
sources:                 # REQUIRED before status: reviewed — cite real references
  - "Rounds, Carol: Hungarian — An Essential Grammar (Routledge, 2nd ed.), chapter “The case system”"
  - "MagyarOK A1+ (Szita/Pelcz), chapter “Találkozás”"
provenance:              # added when MoE validation passes
  authoredBy: "claude-opus-4-8"
  validatedBy: "codex (OpenAI)"
  validatedOn: "2026-07-05"
  moeVerdict: "pass-with-fixes"
blocks: [...]            # teaching content, see below
srsItems: [...]          # spaced-repetition atoms, see below
exercises: [...]         # practice, see below
```

### Links (what comes after the lesson)

```yaml
links:                   # optional, and each kind is optional
  stories: [story-halat-kerek]
  grammar: [accusative]
  drills: [drill-accusative]
  scenarios: [a1-coffee]
```

They become the cards of “Keep going” after the last exercise, in this order. A kind without a link, or whose
area is switched off, has no card. Each entry is the `id` in the target's file. The import refuses an unknown
id, and in a published lesson one that is a draft or retired: before you take such a page down, remove the
links to it. Which links each lesson has, and why, is in [lesson-links.md](lesson-links.md): keep its row in step
(a test compares them). Links are not part of the hashed content, so changing them needs no `version` bump. The import
also refuses a drill of [sound pairs](#sound-pairs-which-of-two-words): it stays closed until native speakers
have confirmed its clips.

### Blocks (teaching content, rendered in order)

| type | payload | use for |
|---|---|---|
| `prose` | `{ text }` | explanation paragraphs |
| `table` | `{ headers: [], rows: [[]], audioColumns?: [0] }` | conjugations, vocab lists, endings. Every cell in an `audioColumns` column (0-based) **gets an audio button**, so those cells must be plain Hungarian |
| `example` | `{ hungarian, english }` | model sentences — **gets a 🔉 audio button automatically** |
| `callout` | `{ text }` | the ONE trap/rule the learner must not miss |

Keep lessons to 3–5 blocks. One callout per lesson beats three.

### SRS items (what the learner will re-see in /review)

```yaml
srsItems:
  - id: "vocab:koszonom"        # vocab:<slug> or grammar:<slug> — globally stable
    payload: { front: "köszönöm", back: "thank you" }
```

- **`vocab:` fronts must be Hungarian** — they get TTS audio and appear on
  review cards. **`grammar:` fronts are English prompts** (no audio is
  generated for them — this is enforced by convention in the audio pipeline).
- Reuse existing item ids across lessons when the word repeats — that's the
  point of stable ids.

### Exercises — the nine types

Every exercise: `id` (kebab, unique within the lesson), `type`, optional
`srs: [item-ids]` (answering updates those items' schedules), `payload`.
All text answers are validated **accent-aware**: right word with wrong/missing
diacritics gets "check your accents", not "wrong". Trailing punctuation and
case are ignored.

| type | payload essentials | notes |
|---|---|---|
| `fill_blank` | `prompt` (with `___`), `answer`, `translation?`, `hint?` | the workhorse |
| `mcq` | `prompt`, `options[]`, `correctIndex` | recognition checks |
| `dropdown` | `prompt` (with `___`), `options[]`, `correct` | binary grammar choices (-ban/-ben) |
| `card_flip` | `front` (Hungarian), `back` | vocabulary; self-graded; gets audio |
| `sentence_build` | `words[]`, `answer`, `translation?` | word order; tiles must join to exactly `answer` — **include punctuation in the tile** (`"vagyok,"`) if the sentence needs it |
| `transform` | `instruction`, `prompt`, `answer`, `translation?` | tense/case/number changes — answer must be the ONLY defensible one |
| `dialogue` | `intro?`, `gaps: [{before, answer, after, translation?}]` | real conversation practice |
| `listening` | `audioText` (Hungarian, **never shown**), `mode: transcribe\|meaning`, `answer` or `options`+`correctIndex` | audio auto-generated from `audioText` |
| `speaking` | `promptText` (shown + model audio), `expected` | **must be a phrase of 2+ words** (schema-enforced — Whisper mangles isolated words) |

## The hard-won rules (each one cost a bug)

1. **Bump `version:` on any content change.** The importer hashes lesson
   content; changed content with an unbumped version fails the import
   (drift guard). This protects learner progress rows keyed to versions.
2. **Speaking prompts are phrases, never single words.** Whisper transcribed
   "nyolc" as "Dolz". Sentences transcribe near-perfectly.
3. **Every Hungarian string that needs audio must be generated before import**
   — run `npm run audio:generate` after adding content; the importer
   hard-fails on a clip missing from `app/audio-manifest.json` (no silent dead
   speaker buttons).
4. **Exact-match traps:** free-response answers (`transform`, `fill_blank`)
   must have exactly one defensible answer. "Answer with the place phrase
   only:" style instructions prevent full-sentence alternatives being marked
   wrong. The MoE review is good at catching these — let it.
5. **Answers with internal commas:** the validator only strips *trailing*
   punctuation. `Nem magyar vagyok, hanem angol` needs the comma in a tile.
6. **Register consistency in dialogues:** don't mix `Jó napot` (formal) with
   `Hogy vagy?` (informal) in one exchange.
7. **`my/your` in possessives:** `bátyám` = *my* brother. Make prompts and
   answers agree in person.
8. **After numbers, singular:** `három ház`, never `három házak`.

## The MoE validation gate (mandatory before `status: reviewed`)

No content reaches learners as `reviewed` on one model's word. The flow:

1. Author with `status: draft` and real `sources:` citations.
2. Run structural validation: `npm run audio:generate && npm run content:import`
   (against the local dev DB — see Workflow below).
3. Cross-validate with Codex:
   ```
   codex exec "<validation prompt naming every file and every grammar claim>" -s read-only
   ```
   Ask it to check: every Hungarian string (spelling incl. diacritics,
   naturalness), every translation, every grammar claim, and **every answer
   key for defensible alternatives**. Demand findings as
   `FILE — SEVERITY — string — problem — correction` + a verdict.
4. Apply every `error`; judge each `questionable` on merits; bump versions.
5. Flip `status: draft` → `reviewed` and add the `provenance:` block.
6. Assessments are held to *higher* scrutiny than lessons — they certify.

The status ladder is honest labeling shown to learners:
`draft` (amber) → `reviewed` = "AI-drafted, provisional" (blue) →
`community_verified` (green, upgraded when crowd corrections confirm it).

## Assessments (`<tier>/_assessment.yaml`)

```yaml
id: a1-assessment
tier: A1
title: "A1 checkpoint — Foundation"
version: 1
exercises: [...]         # same types; 8 items; first attempt counts; 80% passes
```

Cover every module in the tier. No `listening`/`speaking` in checkpoints yet
(keeps them device-independent); revisit when B1/B2 mirror the ECL format.

## Placement test and can-do list

`app/content/placement.yaml` holds the questions of `/placement`: 12 per level, types `mcq`, `dropdown` and `fill_blank`, each with `level` and `skills`. `app/content/can-do.yaml` holds the statements of `/can-do`, linked to lessons. Neither is imported: the app reads them when it is built, so a change needs no `version` bump, only a rebuild. While `placement.yaml` is `status: draft`, the test, its links and its sitemap entry exist only where `IMPORT_DRAFTS` is set (development and tests), not in production. Hold placement items to checkpoint scrutiny (exactly one right answer), keep them different from checkpoint items, and never rename a can-do statement id, because learners' ticks are stored under it.

## Workflow — from idea to production

```bash
git switch -c feat/content-<batch-name> origin/main

# this worktree's own database and settings (docs/build-agent-handbook.md)
scripts/dev-setup.sh
source scripts/dev-env.sh && cd app

# author YAML, then:
npm run audio:generate -- --bundle <name>   # needs ELEVENLABS_API_KEY + ffmpeg
npm run audio:push -- <name>                # upload the new clips
npm run content:import      # schema-validates everything
npm run test:unit           # includes import idempotency + audio manifest checks

# MoE gate (step 3 above), fix, bump versions, set reviewed

# full check, including the browser tests:
cd .. && scripts/verify.sh

git add <each file by name> && git commit  # includes audio-manifest.json, never new MP3s
# merge, then build and ship the image locally (no GitHub Actions): docs/runbooks/hal-deploy.md §6
```

## Audio

Audio files live **outside git**. `app/audio-manifest.json` (committed) says which
clips exist: per text its id, characters, bundle and, per voice, a checksum.

- A clip's address is `/audio/<voice>/<id>.mp3`; the id is the hash of the text.
- Voices: `f` and `m` are the paired default voices, which the visitor switches
  between. `n` is **single-voice** audio that is never swapped, and `d` a dialogue
  with both speakers in one clip. Recordings
  from Wikimedia Commons have the key `commons`.
  The list is in `app/scripts/voices.mjs`.
- `f2`, `m2`, `f3` and `m3` are four more ElevenLabs speakers, used only for [sound pairs](#sound-pairs-which-of-two-words).
- The clips of bundle `in-git` are the ones committed before this change. New
  MP3s are ignored by git.
- A voice added later to a text that has other clips keeps its own `bundle` on
  the file.
- A recording that is not generated also carries `source`, `author`, `licence`,
  `licenceUrl` and `sourceUrl` on its file entry (see [licences.md](licences.md)).

Run from `app/`:

| Command | What it does |
|---|---|
| `npm run audio:generate -- --dry-run` | Prints the clips and characters needed and the allowance. |
| `npm run audio:generate -- --bundle <name>` | Generates what the manifest lacks into bundle `<name>`. `--limit <chars>` caps what is sent. |
| `npm run audio:qa` | Checks each clip without a verdict by transcribing it (see below). Transcribing is billed; new takes are bought only with `--regen`. `--dry-run` sends no audio and shows how much would be sent and what `--regen` would buy. |
| `npm run audio:generate -- --trim` | Cuts the noisy tail off single-word clips and updates their checksums. |
| `npm run audio:push -- <name>` | Packs the bundle and uploads it to the private repository `jaypaulb/learninghungarian-assets`. `audio:pack` only makes the archive in `dist-audio/`. |
| `npm run audio:pull` | Downloads every bundle in the manifest whose files are not on disk. |
| `npm run audio:verify` | Every clip is on disk with its checksum, and no MP3 is unlisted. Run before a release. |

Use a new bundle name for each batch: a push replaces that release's archive.
Push before you merge, or nobody else can get the clips. Never make a bundle public.

**Merging audio from main.** Only when your branch conflicts with `main`, and then once
(`build-agent-handbook.md`, "The pull request", step 2). From the repository root on your content branch,
run `git fetch origin && git merge origin/main`. If Git stops on
`app/audio-manifest.json`, leave the file unstaged and run:

```bash
(cd app && npm run audio:merge)
```

The command reads the three versions from Git and reports text, clip and
clash counts. It keeps each voice with its bundle and honours a removal if
the other side left that clip alone. If both sides changed the same text
and voice differently, it lists the clashes and exits without writing.
Stop and resolve those differences before staging anything.

Review the result, resolve any other conflicts, then finish the merge and
check the files:

```bash
git add app/audio-manifest.json
git commit
cd app && npm run audio:pull && npm run audio:verify
```

**Checking the clips.** Run `audio:qa` after every generation, before you push
the bundle. It sends each clip to ElevenLabs speech-to-text (model `scribe_v3`,
language `hu`) and needs only `ELEVENLABS_API_KEY`, the key `audio:generate`
uses, and ffmpeg. No service runs on your machine.

**What checking costs.** ElevenLabs meters speech-to-text by the length of the
audio sent, per second with no minimum, and silence counts
([billing](https://elevenlabs.io/docs/overview/capabilities/speech-to-text),
[pricing](https://elevenlabs.io/pricing/api), read 2026-12-28). A subscription
includes a number of hours, and the use is taken from the plan's credits at a
rate of the plan, which those pages do not state. Before the first clip is sent,
`audio:qa` prints how many clips and minutes it is about to send;
`-- --dry-run` prints that and sends no audio; with a key set and a take to
buy, it reads the allowance once, at no charge, to say whether the takes would
fit. Each take that `--regen` buys is
transcribed as well. Verdicts given before the move to `scribe_v3` came from
`scribe_v1` (or, earlier still, Whisper) and were not judged again.

An error from ElevenLabs (a refused key, too many requests) or an answer without
a transcript stops the run: the clip is not judged and nothing is bought for it.
Verdicts already given are kept, so run it again.

Strings of three words or more pass at a word error rate of
0.15 or less (0.01 in a text of more than 250 words, where 0.15 would hide dozens
of slurred ones), and only if the last word is heard (a clipped ending is what a bad cut does), of the whole and of each part of a long text. One and two words are not judged by the transcript, which is
unreliable for them, but by their length (0.4 to 3.5 s, without the 0.5 s padding of generated clips)
and pauses (none over 0.6 s inside). The verdict is kept per file in the manifest (`qa`):

- `pass`: fine.
- `listen`: a person has to hear it. The report, `audio-qa-report.md`, lists these.
- `flagged`: a new clip that failed and can still be bought again; the next
  `--regen` run does it.

**Buying again.** `audio:qa -- --regen` buys a failing clip of a new bundle again,
at most 3 times, and keeps the best take: at most 3 x the characters of the failing
texts, behind the same quota guard. See the cost first with `--dry-run`. It stops
early when a new take is heard the same as the last, because then the transcriber
is the likely fault. A paid download that could not be processed stays in
`app/dist-audio/raw/` and is used before anything is bought. Committed clips
(`in-git`) and recordings are never replaced.

To check a clip again, delete its `qa` field. `--sample N` copies N random passing
clips and every `listen` clip to `dist-audio/listen/` for a person to hear.

**Long texts.** A one-voice text over 1,000 characters is bought in parts, cut at
blank lines after the end of a sentence, and joined into one clip with a pause of about 0.7 s.
A longer passage without such a blank line stays whole, and one over 5,000 is refused,
so put blank lines in a long talk.
If a part fails, it is not sent again in that run and no other clip is started; the parts already
paid for wait in `app/dist-audio/raw/`, and the next run buys only the missing ones. A download that does not
match the checksum written beside it is refused until you delete it. A second run in the same folder is refused
while the file `lock` is there; after a kill, delete that file.

**Quota guard.** Before it sends anything, `audio:generate` reads the month's
allowance from ElevenLabs and refuses to start if this run would take use past
`AUDIO_QUOTA_SHARE` of the limit (default 0.8). **Run one generation at a
time:** two runs spend from the same allowance and neither guard sees the other.

**After a failure.** A paid download stays in `app/dist-audio/raw/` until its
clip is in the manifest, and the next run uses it. A request whose outcome is
unknown (server error, lost connection) is not retried, because it may have been
charged; check the ElevenLabs history, then run again.

**Cost per character.** Measured on 2026-12-28: one `eleven_v3` request of 100
characters was charged **48 credits** (ElevenLabs request history; the month's
`character_count` also rose by 48, about half a minute later). So one character
did not cost one credit on this plan. It is one measurement, so the guard still
counts one per character, which overestimates and therefore stops early.

**TTS prerequisites**: `ffmpeg` and an ElevenLabs API key in `ELEVENLABS_API_KEY`. Voices and model are set in `app/scripts/voices.mjs` (`eleven_v3`; `n` uses the same speaker as `f`). Single words have their tail trimmed; anything with a space is left as generated.

Pictures follow the same pattern (`app/image-manifest.json`, `npm run assets:pull -- img`): see [story-authoring.md](story-authoring.md#illustrations).

## Pedagogy guardrails

- **One lesson = one idea.** The callout carries the single trap.
- **Every objective maps to at least one exercise.** If it isn't practised,
  it isn't taught.
- **Sequence types easy→hard:** recognition (mcq/dropdown) → recall
  (fill_blank/card) → production (transform/sentence_build/dialogue) →
  performance (listening/speaking).
- **Reuse validated Hungarian.** New sentences need new validation; sentences
  already through the MoE gate are free.
- **Real-world framing beats abstract drills** — "Kérek egy kávét" over
  disconnected conjugation rows (the table block covers the systematic view).
- **7–9 exercises per lesson.** Below 6 the SRS has too little to work with;
  above 10 completion rates will suffer.
- Curriculum sequence lives in `devdocs/curriculum-plan.md` (52-week map,
  A1→B2); pick the next lesson from there rather than inventing scope.

## Other languages

The lessons explain Hungarian in English. `app/i18n/<language>/` holds the same explanations in another language: `de` (German) is there, for the interface, all A1 lessons and the A1 checkpoint. The Hungarian is never translated or repeated in a way that could change it, and the recordings are the same.

```
app/i18n/de/
├── interface.yaml              # menus, buttons, messages: English text -> German
├── course.yaml                 # titles of modules and lessons, descriptions of modules, names of skills
├── lessons/a1-numbers.yaml     # one file per lesson, by the lesson's id
└── assessments/a1-assessment.yaml
```

A lesson's file has each text with the English it was made from:

```yaml
reviews: []
strings:
  exercises[ex1].prompt:
    en: What is 45?
    de: Was ist 45?
```

- **The app reads these files itself.** They are not imported, so a translation needs no new `version` of the lesson and no database change. It takes effect with the next build.
- **What has no translation is shown in English.** The same goes for a translation whose `en` is no longer what the lesson says: it is out of date, and the learner gets the correct English instead. A teaching block, an exercise and the list of objectives are each shown in one language only: if one of its texts is missing, out of date or wrong, all of it is in English, so that no choice stands out, and the page says so at that place.
- **`npm run i18n:check` says what is missing, out of date or wrong.** It fails for a mistake: a gap `___` that got lost, two choices that became the same, a Hungarian word that disappeared, Hungarian that was changed in a table column. The unit tests run the same check. Missing and out-of-date texts are only reported (`-- --strict` fails on them too).
- **`npm run i18n:check -- add de a2-definite-conjugation`** writes a lesson's texts with an empty `de:` to fill in, and keeps what is there. `course`, `interface` and `a1-assessment` work in place of a lesson's id.
- **After changing English**, correct the translation as well, or run the check and leave it out of date: set `en` to the new text only when the translation says the same again.
- **`reviews`** lists who checked the file, `[]` for nobody. Every page says to someone who chose the language that it is machine-translated and has not been checked by a native speaker. That line may go only when a native speaker has checked everything it stands on.

How to write German:

- Say `du` to the learner, everywhere. Quotation marks are „…“.
- Compare sounds with German, not with English: `s` is like „sch“ in „Schiff“, `sz` like „ß“ in „Fuß“. A short vowel is like the long German one, only short: German „mit“, „Motto“ and „können“ have other vowels. The right choice of an exercise must stay right, and the wrong ones wrong.
- Say „Prädikat“, „konjugieren“, „Digraph“ and „Nullkopula“, and state a rule by what a word does in the sentence, not by where it stands.
- In a Hungarian sentence with a note, only the note changes: `a ház___ (in the house)` becomes `a ház___ (im Haus)`.

A text with `{n}` must be right for 1 as well: one translation per plural form, as below, or wording that needs none.

**A further language** is a further folder: `mkdir app/i18n/uk`, then `add uk interface`, `add uk course` and `add uk <lesson>` for each. The choice in the footer shows every folder. A language with more than two plural forms gives a text with `{n}` one translation per form:

```yaml
"{n} reviews":
  one: "{n} повторення"
  few: "{n} повторення"
  many: "{n} повторень"
  other: "{n} повторення"
```

## Native review

Native speakers confirm or correct the Hungarian one sentence at a time at `/review-queue`. An administrator gives the role at `/admin/reviewers` and follows progress at `/admin/reviews`.

**What is in the queue.** At each import, every content type's `hungarianStrings` fills the table `review_items` (`app/scripts/review-items.mjs`), so a new type is covered without further work. Left out:

- wrong options (kind `option`): they are wrong on purpose;
- strings marked `partial`: single words and fragments inside English text, and the tiles of a `sentence_build` (the whole sentence is queued);
- the `wordlists` type (`review: false`): single dictionary words, some kept off the site on purpose.

**Sentences inside English text** (explanations, callouts, objectives, instructions) are queued when they are quoted with `'…'`, have two words or more, start with a capital or end like a sentence, and have no `…` gap. A quotation that is English, or Hungarian that is wrong on purpose, goes in `app/content/review-not-hungarian.txt`, one per line. A line is matched against the whole quotation, trimmed, brackets included, and counts in every file. A lesson or grammar page may instead show a sentence bare and list it under `hungarianInEnglish` (at the top level of the file, the wording exactly as the text has it): it is queued and confirmed like a quoted one. `content:qa` warns about a bare Hungarian sentence in a page’s English, and about a listed one that no text holds.

Drill frames that generate inflected forms are queued as their parts (the frame and the words), not as every sentence they can make.

**A confirmation belongs to the wording as displayed and the English that belongs to it.** That is all the English read with it: an exercise’s translation, hint, instruction, explanation and right English option, a matching answer’s own partner, a story sentence’s word glosses, the English cells of a table row, a block’s explanation around a quoted sentence, a drill frame’s `en` and `why` (`unit` in `content-strings.mjs`). The item is the sha256 of the two (Unicode NFC, spaces collapsed). Moving a sentence, or re-importing, keeps it. Changing any letter or punctuation mark, in either language, makes a new, unconfirmed item. The same pair in two places is confirmed once for both. A lesson or grammar page is labelled “verified by a native speaker” when every queued sentence shown on it is confirmed (review cards are not on the lesson page and do not count); its `status:` in the YAML does not change. Never set `community_verified` by hand.

A reviewer can withdraw their own latest answer on the queue page: it stops counting, settles nothing and reaches no older answer. An administrator can press “Ask again” for any answered sentence on `/admin/reviews`, confirmed ones included; if the sentence was answered again since the page was loaded, nothing happens and the page says so.

**Sound clips.** Each clip of a [sound pair](#sound-pairs-which-of-two-words) is an item of its own (kind `audio`), and the listener answers “Jól hallható a különbség?” (Can the difference be heard clearly?) with yes or no. `/review-queue?kind=audio` asks for clips only. The confirmation belongs to the sha256 of the **file**: a clip made again has to be confirmed again. Its address in the queue and the drills ends in `?v=` and the start of that checksum, so that no browser plays an older take from its cache. `/admin/reviews` counts clips on a line of their own, outside the totals and the time left. A refused clip is never played. To replace it, take its voice out of the word's entry in `audio-manifest.json`, delete the MP3, and run `audio:generate` and `audio:push`.

**Exercises that leave a file.** The next import retires them: they are no longer shown or counted, take no new answers, and learners' earlier answers to them are kept. Lesson completion is worked out again at that import, and when one comes back. A grammar page marked `retired` leaves the queue.

**Applying a correction.** A correction changes nothing on the site by itself. For each one under “Corrections proposed” on `/admin/reviews`:

1. Open the YAML file it names (`content/<file>`) at the place given (`ref`, for example `exercises[ex3].payload.answer`). A wording used in several places lists each of them: change them all.
2. Check the proposal against the validation gate above. It is a person's suggestion, typed on a phone. The queue shows a fill-in-the-blank with its answer filled in: change the parts of the YAML that make it up.
3. Bump `version`, run `npm run audio:generate -- --bundle <name>` for the new wording, run the content checks, and open a pull request.
4. After the release, the corrected sentence comes up in the queue as a new one. Press “Settled” on the old proposal: it stays on the list until you do.

If a proposal is not to be used, press “Settled” (the sentence stays flagged, so its page is not labelled) or “Ask again” (the answers are set aside and the sentence returns to the queue).
